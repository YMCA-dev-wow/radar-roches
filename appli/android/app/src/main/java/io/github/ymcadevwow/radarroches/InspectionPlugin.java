package io.github.ymcadevwow.radarroches;

import android.content.Context;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Page inspectable par USB (débogage de la WebView) quand le canal « développement » est choisi dans Plus,
 * même si l'APK installé est une publication testeurs. Le choix est gardé pour les démarrages suivants.
 * Un APK fabriqué pour le canal dev reste toujours inspectable (MainActivity).
 */
@CapacitorPlugin(name = "Inspection")
public class InspectionPlugin extends Plugin {
    static final String PREFS = "radar", CLE = "inspection";

    static boolean choisie(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(CLE, false);
    }

    @PluginMethod
    public void regler(PluginCall call) {
        boolean actif = Boolean.TRUE.equals(call.getBoolean("actif", false));
        getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(CLE, actif).apply();
        boolean effectif = actif || MainActivity.canalDev;
        getActivity().runOnUiThread(() -> WebView.setWebContentsDebuggingEnabled(effectif));
        call.resolve();
    }
}
