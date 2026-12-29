package io.github.ymcadevwow.radarroches;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * « Ouvrir avec » et « Partager » depuis une autre appli (WhatsApp, fichiers, e-mail) : les traces reçues sont copiées dans le
 * cache, puis la page (nav.js, seances.html) demande quoi en faire. Rien n'est importé sans accord. Une copie reste jusqu'à la
 * réponse : pendant une navigation radar, la question attend la fin.
 */
@CapacitorPlugin(name = "Ouvrir")
public class OuvrirPlugin extends Plugin {
    private static final long TAILLE_MAX = 30L * 1024 * 1024;
    private static final int NB_MAX = 20;

    private File dossier() { File d = new File(getContext().getCacheDir(), "ouvrir"); d.mkdirs(); return d; }

    @Override
    public void load() { recevoir(getActivity().getIntent()); }

    @Override
    protected void handleOnNewIntent(Intent i) { super.handleOnNewIntent(i); recevoir(i); }

    @SuppressWarnings("deprecation")
    private void recevoir(Intent i) {
        if (i == null || i.getAction() == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        final List<Uri> l = new ArrayList<>();
        switch (i.getAction()) {
            case Intent.ACTION_VIEW: if (i.getData() != null) l.add(i.getData()); break;
            case Intent.ACTION_SEND: { Uri u = i.getParcelableExtra(Intent.EXTRA_STREAM); if (u != null) l.add(u); break; }
            case Intent.ACTION_SEND_MULTIPLE: { ArrayList<Uri> u = i.getParcelableArrayListExtra(Intent.EXTRA_STREAM); if (u != null) l.addAll(u); break; }
            default: return;
        }
        if (l.isEmpty()) return;
        getActivity().setIntent(new Intent(Intent.ACTION_MAIN)); // déjà traité : pas de seconde copie si l'écran est recréé
        new Thread(() -> {
            int n = 0;
            for (Uri u : l) {
                // contenu confié par une autre appli seulement : jamais un chemin de fichier, ni nos propres données
                if (!ContentResolver.SCHEME_CONTENT.equals(u.getScheme()) || (getContext().getPackageName() + ".fileprovider").equals(u.getAuthority())) continue;
                if (n++ >= NB_MAX) break;
                try { copier(u); } catch (Exception e) { /* accès retiré ou fichier trop gros : ignoré, la page dira qu'il n'y a rien */ }
            }
            getActivity().runOnUiThread(() -> getBridge().getWebView().evaluateJavascript("window.fichiersRecus && window.fichiersRecus()", null));
        }).start();
    }

    private void copier(Uri u) throws IOException {
        ByteArrayOutputStream o = new ByteArrayOutputStream();
        try (InputStream in = getContext().getContentResolver().openInputStream(u)) {
            if (in == null) return;
            byte[] b = new byte[65536]; int k;
            while ((k = in.read(b)) > 0) { o.write(b, 0, k); if (o.size() > TAILLE_MAX) throw new IOException("trop gros"); }
        }
        byte[] d = o.toByteArray();
        String nom = nom(u).replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        if (!nom.toLowerCase().matches(".*\\.(fit|gpx|zip|jsonl)$")) nom += extension(d); // nom perdu en route : reconnu à son contenu
        if (nom.length() > 120) nom = nom.substring(nom.length() - 120);
        try (OutputStream s = new FileOutputStream(new File(dossier(), nom))) { s.write(d); }
    }

    private String nom(Uri u) {
        try (Cursor c = getContext().getContentResolver().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        } catch (Exception e) { /* fournisseur sans nom */ }
        return "trace";
    }

    private static String extension(byte[] d) {
        if (d.length > 12 && d[8] == '.' && d[9] == 'F' && d[10] == 'I' && d[11] == 'T') return ".fit";
        if (d.length > 4 && d[0] == 'P' && d[1] == 'K') return ".zip";
        String t = new String(d, 0, Math.min(d.length, 2000), java.nio.charset.StandardCharsets.UTF_8);
        return t.contains("<gpx") ? ".gpx" : "";
    }

    private File[] fichiers() { File[] l = dossier().listFiles(); return l == null ? new File[0] : l; }

    @PluginMethod
    public void attente(PluginCall call) { JSObject r = new JSObject(); r.put("n", fichiers().length); call.resolve(r); }

    @PluginMethod
    public void lire(PluginCall call) {
        JSArray l = new JSArray();
        for (File f : fichiers()) {
            byte[] b = new byte[(int) f.length()];
            try (java.io.DataInputStream in = new java.io.DataInputStream(new FileInputStream(f))) { in.readFully(b); } catch (IOException e) { continue; }
            JSObject x = new JSObject(); x.put("nom", f.getName()); x.put("base64", Base64.encodeToString(b, Base64.NO_WRAP)); l.put(x);
        }
        JSObject r = new JSObject(); r.put("fichiers", l); call.resolve(r);
    }

    @PluginMethod
    public void vider(PluginCall call) { for (File f : fichiers()) f.delete(); call.resolve(); }
}
