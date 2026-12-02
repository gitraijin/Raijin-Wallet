package expo.modules.raijintor

import fr.acinq.secp256k1.Secp256k1
import java.security.MessageDigest

/**
 * BIP352 scanning hot path in libsecp256k1 (secp256k1-kmp). For each tweak
 * from the index server: ecdh = b_scan·tweak, t0 = hash(ecdh || 0),
 * P0 = B_spend + t0·G; returns the first 8 bytes of P0's x (and of P0 + L
 * for the change label), as hex. JavaScript BigInt math is far slower on
 * Hermes; the result is the same as spCandidatePrefixes in silentpayments.ts.
 */
object SilentPayments {
  private val secp = Secp256k1.get()
  private val tag: ByteArray = sha256("BIP0352/SharedSecret".toByteArray())

  private fun sha256(vararg parts: ByteArray): ByteArray {
    val md = MessageDigest.getInstance("SHA-256")
    for (p in parts) md.update(p)
    return md.digest()
  }

  private fun hex(b: ByteArray, from: Int, to: Int): String {
    val sb = StringBuilder((to - from) * 2)
    for (i in from until to) sb.append(String.format("%02x", b[i].toInt() and 0xff))
    return sb.toString()
  }

  private fun unhex(s: String): ByteArray = ByteArray(s.length / 2) { i -> s.substring(2 * i, 2 * i + 2).toInt(16).toByte() }

  /** Each entry "plain" or "plain:labeled"; "" when a tweak is invalid. */
  fun candidates(scanPriv: String, spendPub: String, label: String?, tweaks: List<String>): List<String> {
    val b = unhex(scanPriv)
    val bSpend = secp.pubkeyParse(unhex(spendPub))
    val l = label?.let { secp.pubkeyParse(unhex(it)) }
    val k0 = ByteArray(4)
    return tweaks.map { t ->
      try {
        val ecdh = secp.pubKeyCompress(secp.pubKeyTweakMul(secp.pubkeyParse(unhex(t)), b))
        val t0 = sha256(tag, tag, ecdh, k0)
        val p = secp.pubKeyTweakAdd(bSpend, t0) // 65 bytes, uncompressed: 04 || x || y
        val plain = hex(p, 1, 9)
        if (l == null) plain else plain + ":" + hex(secp.pubKeyCombine(arrayOf(p, l)), 1, 9)
      } catch (e: Exception) {
        ""
      }
    }
  }
}
