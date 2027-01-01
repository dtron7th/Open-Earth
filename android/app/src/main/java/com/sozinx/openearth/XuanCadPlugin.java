package com.sozinx.openearth;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;

/* Export to Xuan CAD (www/blueprint.js): hands a drawing to the Xuan CAD app on the same tablet, which opens it.
   Only Xuan CAD can read the file, and only this one. Its side is OpenDrawingPlugin.java in the Edge-CAD repo. */
@CapacitorPlugin(name = "XuanCAD")
public class XuanCadPlugin extends Plugin {

    private static final String APP = "com.sozinx.edgecad", TYPE = "application/vnd.sozinx.ecad";

    @PluginMethod
    public void open(PluginCall call) { // { opened, installed }: not opened but installed means its version is too old
        String name = call.getString("name", "Blueprint.ecad").replaceAll("[^\\w .-]+", " ").trim(), data = call.getString("data", "");
        JSObject o = new JSObject();
        boolean installed = getContext().getPackageManager().getLaunchIntentForPackage(APP) != null;
        o.put("installed", installed);
        o.put("opened", false);
        if (!installed) { call.resolve(o); return; }
        try {
            File folder = new File(getContext().getCacheDir(), "blueprints");
            File[] old = folder.listFiles();
            if (old != null) { for (File f : old) { f.delete(); } } // one at a time is enough
            if (!folder.isDirectory() && !folder.mkdirs()) { throw new IOException("no folder"); }
            File file = new File(folder, name.isEmpty() ? "Blueprint.ecad" : name);
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(data.getBytes(StandardCharsets.UTF_8)); }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent i = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, TYPE).setPackage(APP);
            i.setClipData(ClipData.newRawUri(name, uri));
            i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            if (i.resolveActivity(getContext().getPackageManager()) != null) {
                getActivity().startActivity(i);
                o.put("opened", true);
            }
            call.resolve(o);
        } catch (IOException | RuntimeException e) {
            call.reject("The drawing could not be exported");
        }
    }
}
