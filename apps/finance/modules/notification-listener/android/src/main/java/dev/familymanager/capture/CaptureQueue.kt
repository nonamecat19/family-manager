package dev.familymanager.capture

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class CaptureQueueItem(
  val key: String,
  val packageName: String,
  val title: String,
  val text: String,
  val postedAt: Long,
)

internal class CaptureQueue(context: Context) {
  private val queueFile = File(context.filesDir, "capture-notification-queue.json")
  private val keyAlias = "fm.capture.notification.queue.v1"
  private val maxItems = 500
  private val maxAgeMillis = 30L * 24 * 60 * 60 * 1000

  fun enqueue(item: CaptureQueueItem) {
    synchronized(queueLock) {
      val entries = load().toMutableList()
      entries.removeAll { it.optString("key") == item.key }
      entries.add(JSONObject()
        .put("key", item.key)
        .put("package_name", item.packageName)
        .put("sealed_title", seal(item.title))
        .put("sealed_text", seal(item.text))
        .put("posted_at", item.postedAt))
      write(JSONArray(entries.takeLast(maxItems)))
    }
  }

  fun peek(limit: Int = maxItems): List<CaptureQueueItem> {
    return synchronized(queueLock) {
      val valid = load()
      write(JSONArray(valid))
      valid.take(limit.coerceIn(0, maxItems)).mapNotNull { entry ->
        runCatching {
          CaptureQueueItem(
            key = entry.getString("key"),
            packageName = entry.getString("package_name"),
            title = unseal(entry.getJSONObject("sealed_title")),
            text = unseal(entry.getJSONObject("sealed_text")),
            postedAt = entry.getLong("posted_at"),
          )
        }.getOrNull()
      }
    }
  }

  fun acknowledge(keys: Set<String>) {
    if (keys.isEmpty()) return
    synchronized(queueLock) {
      val retained = load().filterNot { it.optString("key") in keys }
      write(JSONArray(retained))
    }
  }

  private fun load(): MutableList<JSONObject> {
    val now = System.currentTimeMillis()
    val source = readArray()
    return (0 until source.length()).mapNotNull { index ->
      runCatching { source.getJSONObject(index) }
        .getOrNull()
        ?.takeIf { now - it.optLong("posted_at", 0) in 0..maxAgeMillis }
    }.takeLast(maxItems).toMutableList()
  }

  private fun readArray(): JSONArray = if (!queueFile.exists()) {
    JSONArray()
  } else {
    AtomicFile(queueFile).openRead().bufferedReader(StandardCharsets.UTF_8).use { reader ->
      JSONArray(reader.readText())
    }
  }

  private fun write(array: JSONArray) {
    val atomicFile = AtomicFile(queueFile)
    val output = atomicFile.startWrite()
    try {
      output.write(array.toString().toByteArray(StandardCharsets.UTF_8))
      atomicFile.finishWrite(output)
    } catch (_: Exception) {
      atomicFile.failWrite(output)
      throw IllegalStateException("Could not persist the capture queue")
    }
  }

  private fun seal(value: String): JSONObject {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, secretKey())
    val ciphertext = cipher.doFinal(value.toByteArray(StandardCharsets.UTF_8))
    return JSONObject()
      .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
      .put("data", Base64.encodeToString(ciphertext, Base64.NO_WRAP))
  }

  private fun unseal(sealed: JSONObject): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(
      Cipher.DECRYPT_MODE,
      secretKey(),
      GCMParameterSpec(128, Base64.decode(sealed.getString("iv"), Base64.NO_WRAP)),
    )
    return String(cipher.doFinal(Base64.decode(sealed.getString("data"), Base64.NO_WRAP)), StandardCharsets.UTF_8)
  }

  private fun secretKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(keyAlias, null) as? SecretKey)?.let { return it }
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(KeyGenParameterSpec.Builder(
      keyAlias,
      KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
    ).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build())
    return generator.generateKey()
  }

  companion object {
    private val queueLock = Any()

    fun notificationKey(key: String, postedAt: Long): String {
      val digest = MessageDigest.getInstance("SHA-256")
      return digest.digest("$key$postedAt".toByteArray(StandardCharsets.UTF_8))
        .joinToString("") { "%02x".format(it) }
    }
  }
}
