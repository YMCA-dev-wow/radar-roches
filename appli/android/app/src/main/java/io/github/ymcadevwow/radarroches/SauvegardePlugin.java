package io.github.ymcadevwow.radarroches;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;

/**
 * Sauvegarde complète (sauvegarde.js) : la page fabrique l'archive morceau par morceau, écrite ici dans le cache, puis partagée
 * (Drive, e-mail…) ou enregistrée dans le dossier choisi. À la restauration : journaux du radar et données brutes remis en place.
 * Aucun type plus récent qu'Android 6 dans les signatures (voir SanteLecture).
 */
@CapacitorPlugin(name = "Sauvegarde")
public class SauvegardePlugin extends Plugin {
    private File dossier(String n) { File d = new File(getContext().getFilesDir(), n); d.mkdirs(); return d; }
    private File archives() { File d = new File(getContext().getCacheDir(), "sauvegarde"); d.mkdirs(); return d; }
    private static String nom(PluginCall c) { return new File(c.getString("nom", "")).getName(); } // jamais de chemin
    private File archive(PluginCall c) { return new File(archives(), nom(c)); }
    // même nommage que JournalPlugin.brutDe
    private File journal(PluginCall c) {
        String n = nom(c);
        return Boolean.TRUE.equals(c.getBoolean("brut", false))
                ? new File(dossier("bruts"), n.replaceAll("\\.jsonl$", "").replaceAll("[^A-Za-z0-9._-]", "_") + "_brut.csv.gz")
                : new File(dossier("journaux"), n);
    }

    private static void ajouter(File f, String b64, boolean suite) throws IOException {
        try (OutputStream o = new FileOutputStream(f, suite)) { o.write(Base64.decode(b64, Base64.DEFAULT)); }
    }

    @PluginMethod
    public void commencer(PluginCall call) {
        File[] l = archives().listFiles();
        if (l != null) for (File f : l) f.delete(); // anciennes archives : une seule à la fois dans le cache
        if (nom(call).isEmpty()) { call.reject("nom manquant"); return; }
        call.resolve();
    }

    @PluginMethod
    public void ecrire(PluginCall call) {
        try { ajouter(archive(call), call.getString("base64", ""), true); call.resolve(); }
        catch (Exception e) { call.reject("écriture impossible (mémoire du téléphone pleine ?) : " + e.getMessage()); }
    }

    @PluginMethod
    public void partager(PluginCall call) {
        File f = archive(call);
        if (!f.exists()) { call.reject("archive introuvable : refais la sauvegarde"); return; }
        Uri u = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", f);
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("application/zip");
        i.putExtra(Intent.EXTRA_STREAM, u);
        i.putExtra(Intent.EXTRA_SUBJECT, f.getName());
        i.setClipData(android.content.ClipData.newRawUri("", u));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        Intent choix = Intent.createChooser(i, "Envoyer la sauvegarde");
        choix.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(choix);
        call.resolve();
    }

    @PluginMethod
    public void enregistrer(PluginCall call) {
        if (!archive(call).exists()) { call.reject("archive introuvable : refais la sauvegarde"); return; }
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/zip");
        i.putExtra(Intent.EXTRA_TITLE, nom(call));
        try { startActivityForResult(call, i, "enregistre"); }
        catch (Exception e) { call.reject("pas de gestionnaire de fichiers sur ce téléphone : utilise « Partager »"); }
    }

    @ActivityCallback
    private void enregistre(PluginCall call, ActivityResult r) {
        if (call == null) return;
        Uri u = r.getResultCode() == Activity.RESULT_OK && r.getData() != null ? r.getData().getData() : null;
        if (u == null) { JSObject o = new JSObject(); o.put("fait", false); call.resolve(o); return; } // annulé
        File f = archive(call);
        new Thread(() -> {
            try (InputStream e = new FileInputStream(f); OutputStream s = getContext().getContentResolver().openOutputStream(u)) {
                if (s == null) throw new IOException("dossier inaccessible");
                byte[] b = new byte[65536]; int n;
                while ((n = e.read(b)) > 0) s.write(b, 0, n);
                s.flush();
            } catch (Exception e) { call.reject("enregistrement impossible : " + e.getMessage()); return; }
            JSObject o = new JSObject(); o.put("fait", true); call.resolve(o);
        }).start();
    }

    @PluginMethod
    public void lire(PluginCall call) {
        int n = Math.min(call.getInt("n", 0), 4 * 1024 * 1024);
        try (RandomAccessFile f = new RandomAccessFile(journal(call), "r")) {
            f.seek(call.getInt("debut", 0));
            byte[] b = new byte[n]; int lu = 0, k;
            while (lu < n && (k = f.read(b, lu, n - lu)) > 0) lu += k;
            JSObject o = new JSObject(); o.put("base64", Base64.encodeToString(b, 0, lu, Base64.NO_WRAP)); call.resolve(o);
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    // un journal n'apparaît qu'une fois complet (fichier provisoire renommé) ; un journal déjà là n'est jamais remplacé
    @PluginMethod
    public void restaurer(PluginCall call) {
        File f = journal(call), tmp = new File(archives(), "restauration.tmp");
        if (nom(call).isEmpty()) { call.reject("nom manquant"); return; }
        try {
            ajouter(tmp, call.getString("base64", ""), !Boolean.TRUE.equals(call.getBoolean("debut", false)));
            if (Boolean.TRUE.equals(call.getBoolean("fin", false)) && !f.exists()) {
                File p = new File(f.getPath() + ".part");
                try (InputStream e = new FileInputStream(tmp); OutputStream s = new FileOutputStream(p)) { byte[] b = new byte[65536]; int n; while ((n = e.read(b)) > 0) s.write(b, 0, n); }
                Long d = call.getLong("date"); if (d != null && d > 0) p.setLastModified(d);
                if (!p.renameTo(f)) { p.delete(); throw new IOException("écriture refusée"); }
                tmp.delete();
            }
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }
}
