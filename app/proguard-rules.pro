# Prism AI — règles R8 (release)
-keepattributes *Annotation*, InnerClasses, Signature

# kotlinx.serialization
-dontnote kotlinx.serialization.**
-keep,includedescriptorclasses class com.prismai.app.**$$serializer { *; }
-keepclassmembers class com.prismai.app.** {
    *** Companion;
}
-keepclasseswithmembers class com.prismai.app.** {
    kotlinx.serialization.KSerializer serializer(...);
}
