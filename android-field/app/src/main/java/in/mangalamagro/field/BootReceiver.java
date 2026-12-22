package in.mangalamagro.field;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Restart location sharing after a phone restart or app update, if still logged in. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (Store.active(context)) LocationService.start(context);
    }
}
