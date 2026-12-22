import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteStatement;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import org.json.JSONArray;
import org.json.JSONObject;

// Test-only bridge to the Android framework SQLite engine, launched by app_process.
public class AndroidSqliteBridge {
    static String[] args(JSONArray values) throws Exception {
        String[] result = new String[values.length()];
        for (int i = 0; i < result.length; i++) result[i] = values.isNull(i) ? null : values.getString(i);
        return result;
    }
    static void execute(SQLiteDatabase db, JSONObject statement) throws Exception {
        try (SQLiteStatement compiled = db.compileStatement(statement.getString("sql"))) {
            JSONArray values = statement.getJSONArray("values");
            for (int i = 0; i < values.length(); i++) {
                Object value = values.get(i);
                if (value == JSONObject.NULL) compiled.bindNull(i + 1);
                else if (value instanceof Number) compiled.bindLong(i + 1, ((Number) value).longValue());
                else compiled.bindString(i + 1, value.toString());
            }
            compiled.execute();
        }
    }
    static JSONArray query(SQLiteDatabase db, JSONObject request) throws Exception {
        JSONArray result = new JSONArray();
        try (Cursor cursor = db.rawQuery(request.getString("sql"), args(request.getJSONArray("values")))) {
            while (cursor.moveToNext()) {
                JSONObject row = new JSONObject();
                for (int i = 0; i < cursor.getColumnCount(); i++) {
                    Object value = cursor.isNull(i) ? JSONObject.NULL : cursor.getType(i) == Cursor.FIELD_TYPE_INTEGER
                        ? Long.valueOf(cursor.getLong(i)) : cursor.getString(i);
                    row.put(cursor.getColumnName(i), value);
                }
                result.put(row);
            }
        }
        return result;
    }
    public static void main(String[] args) throws Exception {
        try (SQLiteDatabase db = SQLiteDatabase.openOrCreateDatabase(args[0], null);
             BufferedReader input = new BufferedReader(new InputStreamReader(System.in, "UTF-8"))) {
            db.setForeignKeyConstraintsEnabled(true);
            String line;
            while ((line = input.readLine()) != null) {
                JSONObject response = new JSONObject();
                try {
                    JSONObject request = new JSONObject(line);
                    if (request.getString("op").equals("query")) response.put("result", query(db, request));
                    else {
                        JSONArray statements = request.getJSONArray("statements");
                        db.beginTransaction();
                        try {
                            for (int i = 0; i < statements.length(); i++) execute(db, statements.getJSONObject(i));
                            db.setTransactionSuccessful();
                        } finally { db.endTransaction(); }
                        response.put("result", true);
                    }
                } catch (Exception e) { response.put("error", e.toString()); }
                System.out.println(response.toString());
                System.out.flush();
            }
        }
    }
}
