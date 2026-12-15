package io.github.ymcadevwow.radarroches;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VeillePlugin.class); // maintien du processeur pendant la navigation, écran éteint
        registerPlugin(SonPlugin.class);    // sons et voix joués par Android (continuent écran éteint)
        registerPlugin(JournalPlugin.class); // journal de session, état de l'appareil
        registerPlugin(ZonesPlugin.class);   // relief des zones téléchargé à la demande
        registerPlugin(TuilesPlugin.class);  // tuiles du relevé décodées par Android (écran éteint)
        registerPlugin(SautPlugin.class);    // détection des sauts (accéléromètre, baromètre), version d'essai
        registerPlugin(CalculPlugin.class);  // calcul long en tâche de fond (récap de l'année), notification de progression
        registerPlugin(SantePlugin.class);   // Health Connect : séances et fréquence cardiaque des autres applis (prototype)
        super.onCreate(savedInstanceState);
        // Canal dev : page inspectable par USB (chrome://inspect) pour diagnostiquer sur le téléphone ; jamais sur « testeurs »
        try (java.io.InputStream in = getAssets().open("public/version.json")) {
            String v = new java.util.Scanner(in, "UTF-8").useDelimiter("\\A").next();
            if (v.contains("\"canal\":\"dev\"")) android.webkit.WebView.setWebContentsDebuggingEnabled(true);
        } catch (Exception e) { /* version inconnue : pas d'inspection */ }

        // Geste retour : page précédente ; pendant la navigation radar, il ne quitte jamais le radar
        // (l'appli passe seulement en arrière-plan, le radar continue) ; depuis l'accueil, l'appli passe en arrière-plan.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView vue = getBridge().getWebView();
                vue.evaluateJavascript("window.radarEnCours === true", enCours -> {
                    if ("true".equals(enCours)) moveTaskToBack(true);
                    else if (vue.canGoBack()) vue.goBack();
                    else moveTaskToBack(true);
                });
            }
        });
    }
}
