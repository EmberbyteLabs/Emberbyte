package org.emberbytelabs.emberbyte;

import android.content.*;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.*;

// A system camera can write one private scratch picture for the current QR scan.
// No gallery permission, general filesystem access or personal media directory.
public final class PhotoProvider extends ContentProvider {
    private static final Uri URI=Uri.parse("content://org.emberbytelabs.emberbyte.scan/code.jpg");
    private static File file(Context context) { return new File(context.getCacheDir(),"emberbyte-code.jpg"); }
    static Uri fresh(Context context) throws IOException {
        try (FileOutputStream out=new FileOutputStream(file(context))) { out.flush(); }
        return URI;
    }
    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return URI.equals(uri) ? "image/jpeg" : null; }
    @Override public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        if (!URI.equals(uri)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file(getContext()),ParcelFileDescriptor.parseMode(mode));
    }
    @Override public Cursor query(Uri uri,String[] projection,String selection,String[] args,String order) {
        if (!URI.equals(uri)) return null;
        MatrixCursor cursor=new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE});
        cursor.addRow(new Object[]{"code.jpg",file(getContext()).length()});
        return cursor;
    }
    @Override public Uri insert(Uri uri,ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri,String where,String[] args) { return 0; }
    @Override public int update(Uri uri,ContentValues values,String where,String[] args) { return 0; }
}
