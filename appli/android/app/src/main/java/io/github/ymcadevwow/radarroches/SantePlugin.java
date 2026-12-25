package io.github.ymcadevwow.radarroches;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.health.connect.HealthConnectManager;
import android.health.connect.HealthPermissions;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.Executors;

/**
 * Health Connect (prototype, 16/11/2026) : ce que les autres applis (Garmin Connect, Suunto…) déposent dans le carnet de
 * santé d'Android — séances, fréquence cardiaque, vitesse, distance, trace GPS. Lecture seule, sur le téléphone, sans
 * compte ni serveur. Health Connect fait partie d'Android depuis la version 14 (API 34) : API du système, pas de bibliothèque.
 * ATTENTION : aucune méthode ni champ de cette classe ne doit avoir un type android.health.* (ou plus récent que minSdk) dans sa
 * signature. Capacitor liste les méthodes de chaque plugin au lancement : un type inconnu du téléphone arrête l'appli
 * (Android 13 et moins). Ces appels sont dans SanteLecture, chargée seulement à l'usage.
 * diagnostic() ne renvoie que des comptes et des résumés (pas de coordonnées) : le rapport sert à savoir ce qui est disponible.
 */
@SuppressLint("NewApi") // appels à Health Connect seulement si Android 14+ (dispo())
@CapacitorPlugin(name = "Sante", permissions = {
    @Permission(alias = "sante", strings = {
        HealthPermissions.READ_EXERCISE, HealthPermissions.READ_EXERCISE_ROUTES, HealthPermissions.READ_HEART_RATE,
        HealthPermissions.READ_SPEED, HealthPermissions.READ_DISTANCE, HealthPermissions.READ_HEALTH_DATA_HISTORY })
})
public class SantePlugin extends Plugin {
    private static final String[] PERMS = { HealthPermissions.READ_EXERCISE, HealthPermissions.READ_EXERCISE_ROUTES, HealthPermissions.READ_HEART_RATE,
        HealthPermissions.READ_SPEED, HealthPermissions.READ_DISTANCE, HealthPermissions.READ_HEALTH_DATA_HISTORY };
    private static final String GARMIN = "com.garmin.android.apps.connectmobile";

    private boolean dispo() { return Build.VERSION.SDK_INT >= 34; }

    private JSObject etatObj() {
        JSObject r = new JSObject();
        r.put("disponible", dispo()); r.put("android", Build.VERSION.SDK_INT);
        JSObject p = new JSObject();
        for (String s : PERMS) p.put(s.substring(s.lastIndexOf('.') + 1), getContext().checkSelfPermission(s) == PackageManager.PERMISSION_GRANTED);
        r.put("permissions", p);
        boolean g; try { getContext().getPackageManager().getPackageInfo(GARMIN, 0); g = true; } catch (Exception e) { g = false; }
        r.put("garminConnect", g);
        return r;
    }

    @PluginMethod
    public void etat(PluginCall call) { call.resolve(etatObj()); }

    @PluginMethod
    public void demander(PluginCall call) {
        if (!dispo()) { call.reject("Health Connect intégré : Android 14 ou plus"); return; }
        if (getPermissionState("sante") == PermissionState.GRANTED) { call.resolve(etatObj()); return; }
        requestPermissionForAlias("sante", call, "apresDemande");
    }

    @PermissionCallback
    private void apresDemande(PluginCall call) { call.resolve(etatObj()); }

    // écran d'Android où l'on accorde ou retire les autorisations Health Connect de l'appli
    @PluginMethod
    public void reglages(PluginCall call) {
        if (!dispo()) { call.reject("Android 14 ou plus"); return; }
        try {
            Intent i = new Intent(HealthConnectManager.ACTION_MANAGE_HEALTH_PERMISSIONS);
            i.putExtra(Intent.EXTRA_PACKAGE_NAME, getContext().getPackageName());
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); }
    }

    @PluginMethod
    public void diagnostic(PluginCall call) {
        if (!dispo()) { call.reject("Health Connect intégré : Android 14 ou plus"); return; }
        final int jours = call.getInt("jours", 30);
        Executors.newSingleThreadExecutor().execute(() -> {
            JSObject r = etatObj();
            try {
                SanteLecture.diagnostic(getContext(), jours, r);
                call.resolve(r);
            } catch (Exception e) { call.reject(e.toString()); }
        });
    }
}
