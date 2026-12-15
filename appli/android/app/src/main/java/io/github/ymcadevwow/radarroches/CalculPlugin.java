package io.github.ymcadevwow.radarroches;

import android.app.NotificationManager;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Calcul en tâche de fond (CalculService) : demarrer({ titre, texte }), progres({ titre, texte, fait, total }),
 * terminer({ titre?, texte? }) : arrête le service et, avec un titre, laisse une notification « prêt » qui ouvre l'appli.
 */
@CapacitorPlugin(name = "Calcul")
public class CalculPlugin extends Plugin {
    @PluginMethod
    public void demarrer(PluginCall call) {
        Intent i = new Intent(getContext(), CalculService.class)
            .putExtra("titre", call.getString("titre", "Radar roches")).putExtra("texte", call.getString("texte", ""));
        try {
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(i); else getContext().startService(i);
            call.resolve();
        } catch (Exception e) { call.reject(e.getMessage()); } // ex. appli déjà en arrière-plan (Android 12+)
    }

    @PluginMethod
    public void progres(PluginCall call) {
        NotificationManager nm = (NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
        nm.notify(CalculService.ID, CalculService.enCours(getContext(), call.getString("titre", "Radar roches"),
            call.getString("texte", ""), call.getInt("fait", 0), call.getInt("total", 0)));
        call.resolve();
    }

    @PluginMethod
    public void terminer(PluginCall call) {
        getContext().stopService(new Intent(getContext(), CalculService.class));
        NotificationManager nm = (NotificationManager) getContext().getSystemService(android.content.Context.NOTIFICATION_SERVICE);
        nm.cancel(CalculService.ID);
        String titre = call.getString("titre");
        if (titre != null) {
            CalculService.canaux(getContext());
            nm.notify(CalculService.ID_FIN, new NotificationCompat.Builder(getContext(), CalculService.CANAL_FIN)
                .setSmallIcon(android.R.drawable.star_on)
                .setContentTitle(titre).setContentText(call.getString("texte", ""))
                .setAutoCancel(true).setContentIntent(CalculService.ouvrirAppli(getContext())).build());
        }
        call.resolve();
    }
}
