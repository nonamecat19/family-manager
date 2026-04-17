package dev.familymanager.notes

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Parcelable
import android.provider.OpenableColumns
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors

object ShareInbox {
  private const val TAG = "ShareInbox"
  private const val MAX_TEXT = 20_000
  private const val MAX_SUBJECT = 500
  private const val MAX_NAME = 120
  private const val MAX_FILES = 5
  private const val MAX_FILE_BYTES = 10L * 1024 * 1024
  private const val MAX_HELD_BYTES = 60L * 1024 * 1024
  private const val MAX_HELD_FILES = 120
  private const val MAX_PIXELS = 50L * 1000 * 1000
  private const val TOO_LARGE = "too_large"
  private const val UNSUPPORTED = "unsupported_type"
  private const val UNREADABLE = "unreadable"
  private const val INBOX_FULL = "inbox_full"
  private const val TOO_MANY = "too_many"
  private val CONTROL = Regex("[\\u0000-\\u001f\\u007f]")
  private val HEIF_BRANDS = setOf("heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1")
  private val EXTENSIONS = mapOf(
    "image/jpeg" to "jpg",
    "image/png" to "png",
    "image/gif" to "gif",
    "image/webp" to "webp",
    "image/heic" to "heic",
  )
  private val executor = Executors.newSingleThreadExecutor()

  private class Incoming(
    val text: String,
    val subject: String,
    val shortened: Boolean,
    val streams: List<Uri>,
    val tooMany: Boolean,
  )

  private sealed class Outcome {
    class Copied(val json: JSONObject, val size: Long) : Outcome()
    class Refused(val reason: String) : Outcome()
  }

  fun accept(activity: Activity, intent: Intent?, restored: Boolean) {
    if (intent == null) return
    val action = intent.action
    if (action != Intent.ACTION_SEND && action != Intent.ACTION_SEND_MULTIPLE) return
    val replayed = restored || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0
    val share = if (replayed) {
      null
    } else {
      try {
        read(intent, action)
      } catch (error: Exception) {
        Log.w(TAG, "a shared item could not be read", error)
        null
      }
    }
    consume(intent)
    if (share == null) return
    val context = activity.applicationContext
    executor.execute {
      try {
        store(context, share)
      } catch (error: Throwable) {
        Log.w(TAG, "a shared item was not kept", error)
      }
    }
  }

  private fun consume(intent: Intent) {
    intent.action = Intent.ACTION_MAIN
    intent.replaceExtras(null as Bundle?)
    intent.clipData = null
  }

  private fun read(intent: Intent, action: String): Incoming {
    val rawText = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: ""
    val rawSubject = intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)?.toString() ?: ""
    val streams = if (action == Intent.ACTION_SEND) listOfNotNull(stream(intent)) else streams(intent)
    val text = clip(rawText, MAX_TEXT)
    return Incoming(
      text = text,
      subject = clip(rawSubject.replace(CONTROL, " ").trim(), MAX_SUBJECT),
      shortened = text.length < rawText.length,
      streams = streams.take(MAX_FILES),
      tooMany = streams.size > MAX_FILES,
    )
  }

  @Suppress("DEPRECATION")
  private fun stream(intent: Intent): Uri? =
    if (Build.VERSION.SDK_INT >= 33) {
      intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      intent.getParcelableExtra<Parcelable>(Intent.EXTRA_STREAM) as? Uri
    }

  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri> =
    if (Build.VERSION.SDK_INT >= 33) {
      intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)?.filterNotNull() ?: emptyList()
    } else {
      intent.getParcelableArrayListExtra<Parcelable>(Intent.EXTRA_STREAM)?.filterIsInstance<Uri>() ?: emptyList()
    }

  private fun clip(value: String, limit: Int): String {
    if (value.length <= limit) return value
    var end = limit
    if (end > 0 && Character.isHighSurrogate(value[end - 1])) end -= 1
    return value.substring(0, end)
  }

  private fun store(context: Context, share: Incoming) {
    val root = File(context.filesDir, "share-inbox")
    val incoming = File(root, "incoming")
    val tmp = File(root, "tmp")
    incoming.mkdirs()
    tmp.mkdirs()
    tmp.listFiles()?.forEach { it.delete() }
    var count = 0
    var bytes = 0L
    root.walkTopDown().filter { it.isFile && it.parentFile != tmp }.forEach {
      count += 1
      bytes += it.length()
    }
    if (count >= MAX_HELD_FILES || bytes >= MAX_HELD_BYTES) {
      countRefusal(root)
      return
    }
    val id = UUID.randomUUID().toString()
    val files = JSONArray()
    val refused = JSONArray()
    val kept = mutableListOf<File>()
    if (share.tooMany) refused.put(TOO_MANY)
    for (uri in share.streams) {
      when (val outcome = copy(context, uri, id, files.length(), root, tmp, MAX_HELD_BYTES - bytes)) {
        is Outcome.Copied -> {
          files.put(outcome.json)
          kept.add(File(root, outcome.json.getString("file")))
          bytes += outcome.size
        }
        is Outcome.Refused -> refused.put(outcome.reason)
      }
    }
    if (share.text.isBlank() && share.subject.isEmpty() && files.length() == 0 && refused.length() == 0) return
    val manifest = JSONObject()
      .put("version", 1)
      .put("id", id)
      .put("receivedAt", System.currentTimeMillis())
      .put("text", share.text)
      .put("subject", share.subject)
      .put("shortened", share.shortened)
      .put("files", files)
      .put("refused", refused)
    val part = File(tmp, "$id.json")
    part.writeText(manifest.toString(), Charsets.UTF_8)
    if (!part.renameTo(File(incoming, "$id.json"))) {
      part.delete()
      kept.forEach { it.delete() }
    }
  }

  private fun copy(context: Context, uri: Uri, id: String, index: Int, root: File, tmp: File, room: Long): Outcome {
    if (uri.scheme != "content") return Outcome.Refused(UNSUPPORTED)
    val authority = uri.encodedAuthority ?: return Outcome.Refused(UNSUPPORTED)
    if (authority.contains('@') || authority.contains('%')) return Outcome.Refused(UNSUPPORTED)
    val own = context.packageName
    if (authority == own || authority.startsWith("$own.")) return Outcome.Refused(UNSUPPORTED)
    val owner = try {
      context.packageManager.resolveContentProvider(authority, 0)?.packageName
    } catch (error: Exception) {
      null
    }
    if (owner == own) return Outcome.Refused(UNSUPPORTED)
    val resolver = context.contentResolver
    var name = ""
    var declared = -1L
    try {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          val nameAt = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (nameAt >= 0 && !cursor.isNull(nameAt)) name = cursor.getString(nameAt) ?: ""
          val sizeAt = cursor.getColumnIndex(OpenableColumns.SIZE)
          if (sizeAt >= 0 && !cursor.isNull(sizeAt)) declared = cursor.getLong(sizeAt)
        }
      }
    } catch (error: Exception) {
      Log.w(TAG, "a shared file did not describe itself", error)
    }
    if (declared > MAX_FILE_BYTES) return Outcome.Refused(TOO_LARGE)
    val limit = minOf(MAX_FILE_BYTES, room)
    if (limit <= 0) return Outcome.Refused(INBOX_FULL)
    val part = File(tmp, "$id-$index.part")
    val head = ByteArray(16)
    var headSize = 0
    var total = 0L
    try {
      val input = resolver.openInputStream(uri) ?: return Outcome.Refused(UNREADABLE)
      input.use { stream ->
        part.outputStream().use { out ->
          val buffer = ByteArray(64 * 1024)
          while (true) {
            val read = stream.read(buffer)
            if (read < 0) break
            total += read
            if (total > limit) break
            if (headSize < head.size) {
              val take = minOf(read, head.size - headSize)
              System.arraycopy(buffer, 0, head, headSize, take)
              headSize += take
            }
            out.write(buffer, 0, read)
          }
        }
      }
    } catch (error: Exception) {
      part.delete()
      Log.w(TAG, "a shared file could not be copied", error)
      return Outcome.Refused(UNREADABLE)
    }
    if (total > limit) {
      part.delete()
      return Outcome.Refused(if (limit < MAX_FILE_BYTES) INBOX_FULL else TOO_LARGE)
    }
    val type = if (total == 0L) null else sniff(head, headSize)
    val extension = type?.let { EXTENSIONS[it] }
    if (type == null || extension == null) {
      part.delete()
      return Outcome.Refused(if (total == 0L) UNREADABLE else UNSUPPORTED)
    }
    if (!fits(part, type)) {
      part.delete()
      return Outcome.Refused(TOO_LARGE)
    }
    val file = File(root, "$id-$index.$extension")
    if (!part.renameTo(file)) {
      part.delete()
      return Outcome.Refused(UNREADABLE)
    }
    val label = clip(name.replace(CONTROL, " ").replace('/', ' ').replace('\\', ' ').trim(), MAX_NAME)
    val json = JSONObject().put("file", file.name).put("type", type).put("size", total).put("name", label)
    return Outcome.Copied(json, total)
  }

  private fun fits(file: File, type: String): Boolean {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    try {
      BitmapFactory.decodeFile(file.path, bounds)
    } catch (error: Exception) {
      return false
    }
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return type == "image/heic" && Build.VERSION.SDK_INT < 28
    return bounds.outWidth.toLong() * bounds.outHeight.toLong() <= MAX_PIXELS
  }

  private fun sniff(head: ByteArray, size: Int): String? {
    fun at(index: Int): Int = if (index < size) head[index].toInt() and 0xff else -1
    fun ascii(from: Int, text: String): Boolean = text.indices.all { at(from + it) == text[it].code }
    return when {
      at(0) == 0xff && at(1) == 0xd8 && at(2) == 0xff -> "image/jpeg"
      at(0) == 0x89 && ascii(1, "PNG") && at(4) == 0x0d && at(5) == 0x0a && at(6) == 0x1a && at(7) == 0x0a -> "image/png"
      ascii(0, "GIF8") -> "image/gif"
      ascii(0, "RIFF") && ascii(8, "WEBP") -> "image/webp"
      ascii(4, "ftyp") && HEIF_BRANDS.any { ascii(8, it) } -> "image/heic"
      else -> null
    }
  }

  private fun countRefusal(root: File) {
    val file = File(root, "refused.json")
    val count = try {
      if (file.exists()) JSONObject(file.readText(Charsets.UTF_8)).optInt("count", 0) else 0
    } catch (error: Exception) {
      0
    }
    file.writeText(JSONObject().put("count", minOf(count + 1, 999)).put("at", System.currentTimeMillis()).toString(), Charsets.UTF_8)
  }
}
