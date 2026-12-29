package io.github.ymcadevwow.radarroches;

import android.os.Bundle;
import android.webkit.WebView;
import android.view.ViewGroup;
import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static boolean canalDev = false; // APK fabriqué pour le canal développement

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InspectionPlugin.class); // accès USB (débogage de la page) si canal dev choisi dans Plus
        registerPlugin(VeillePlugin.class); // maintien du processeur pendant la navigation, écran éteint
        registerPlugin(SonPlugin.class);    // sons et voix joués par Android (continuent écran éteint)
        registerPlugin(JournalPlugin.class); // journal de session, état de l'appareil
        registerPlugin(ZonesPlugin.class);   // relief des zones téléchargé à la demande
        registerPlugin(TuilesPlugin.class);  // tuiles du relevé décodées par Android (écran éteint)
        registerPlugin(SautPlugin.class);    // détection des sauts (accéléromètre, baromètre), version d'essai
        registerPlugin(CalculPlugin.class);  // calcul long en tâche de fond (récap de l'année), notification de progression
        registerPlugin(SantePlugin.class);   // Health Connect : séances et fréquence cardiaque des autres applis (prototype)
        registerPlugin(GarminPlugin.class);  // séances Garmin Connect par la clé personnelle (facultatif)
        registerPlugin(StockagePlugin.class);   // place occupée, fichiers temporaires
        registerPlugin(SauvegardePlugin.class); // sauvegarde complète : partage, enregistrement, journaux restaurés
        registerPlugin(OuvrirPlugin.class);  // traces reçues par « Ouvrir avec » ou « Partager »
        super.onCreate(savedInstanceState);
        // Page inspectable par USB (chrome://inspect, import depuis l'ordinateur) : APK du canal dev, ou canal « développement »
        // choisi dans Plus (InspectionPlugin) ; jamais pour un testeur resté sur le canal testeurs
        try (java.io.InputStream in = getAssets().open("public/version.json")) {
            String v = new java.util.Scanner(in, "UTF-8").useDelimiter("\\A").next();
            canalDev = v.contains("\"canal\":\"dev\"");
        } catch (Exception e) { /* version inconnue : canal testeurs */ }
        if (canalDev || InspectionPlugin.choisie(this)) android.webkit.WebView.setWebContentsDebuggingEnabled(true);

        // Clavier : en affichage bord à bord (Android 15), il recouvre la page au lieu de la réduire. On reprend les marges
        // posées par Capacitor (barres système, encoche) en ajoutant la hauteur du clavier en bas : la page rétrécit,
        // les feuilles du bas remontent au-dessus du clavier et le champ en cours de saisie reste visible.
        WebView vueW = getBridge().getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(vueW, (v, wi) -> {
            Insets b = wi.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = wi.getInsets(WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            mlp.leftMargin = b.left; mlp.topMargin = b.top; mlp.rightMargin = b.right;
            mlp.bottomMargin = Math.max(b.bottom, ime.bottom);
            v.setLayoutParams(mlp);
            return WindowInsetsCompat.CONSUMED;
        });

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
