package io.github.ymcadevwow.radarroches;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;

/**
 * Mémoire du téléphone occupée par l'appli (stockage.html), en octets, et vidage des fichiers temporaires.
 * Au démarrage : sauvegardes et exports de plus de 3 jours effacés du cache (l'original est ailleurs, ou déjà envoyé).
 * Aucun type plus récent qu'Android 6 dans les signatures (voir SanteLecture).
 */
@CapacitorPlugin(name = "Stockage")
public class StockagePlugin extends Plugin {
    private static final String[] TEMPORAIRES = { "sauvegarde", "export" };
    private static final long AGE_MAX = 3L * 86400000L;

    @Override
    public void load() {
        final Context c = getContext();
        new Thread(() -> { try { vider(c, System.currentTimeMillis() - AGE_MAX); } catch (Exception e) { /* nouvel essai au prochain démarrage */ } }).start();
    }

    private static void vider(Context c, long avant) {
        for (String n : TEMPORAIRES) {
            File[] l = new File(c.getCacheDir(), n).listFiles();
            if (l != null) for (File f : l) if (f.isFile() && f.lastModified() <= avant) f.delete();
        }
    }

    private static long taille(File f) {
        if (f == null || !f.exists()) return 0;
        if (f.isFile()) return f.length();
        long s = 0; File[] l = f.listFiles();
        if (l != null) for (File x : l) s += taille(x);
        return s;
    }

    private static JSObject dossier(File d) {
        JSObject o = new JSObject(); File[] l = d.listFiles();
        o.put("n", l == null ? 0 : l.length); o.put("taille", taille(d));
        return o;
    }

    @PluginMethod
    public void mesurer(PluginCall call) {
        new Thread(() -> {
            try {
                Context c = getContext(); ApplicationInfo i = c.getApplicationInfo(); File f = c.getFilesDir(), donnees = f.getParentFile();
                long appli = taille(new File(i.sourceDir)); // bibliothèques : lues dans l'APK, ou extraites à côté
                if (i.nativeLibraryDir != null) appli += taille(new File(i.nativeLibraryDir));
                long total = 0; File[] l = donnees == null ? null : donnees.listFiles();
                if (l != null) for (File x : l) if (!x.getName().equals("lib")) total += taille(x); // lib : lien vers les bibliothèques déjà comptées
                JSObject r = new JSObject();
                r.put("appli", appli); r.put("donnees", total); r.put("libre", f.getUsableSpace());
                r.put("relief", taille(new File(f, "zones"))); r.put("temporaires", taille(c.getCacheDir()));
                r.put("journaux", dossier(new File(f, "journaux"))); r.put("bruts", dossier(new File(f, "bruts")));
                call.resolve(r);
            } catch (Exception e) { call.reject("mesure impossible : " + e.getMessage()); }
        }).start();
    }

    @PluginMethod
    public void viderTemporaires(PluginCall call) {
        try { vider(getContext(), Long.MAX_VALUE); } catch (Exception e) { call.reject(e.getMessage()); return; }
        getActivity().runOnUiThread(() -> { getBridge().getWebView().clearCache(true); call.resolve(); });
    }
}
