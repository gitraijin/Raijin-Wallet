# tor-android: the native library (libtor.so) finds fields and methods of these
# classes by name over JNI. R8 must neither rename nor remove them, or Tor
# crashes on start ("no J field torConfiguration in TorService").
-keep class org.torproject.jni.** { *; }
-keep class net.freehaven.tor.control.** { *; }

# secp256k1-kmp: the JNI library binds to these classes by name.
-keep class fr.acinq.secp256k1.** { *; }
