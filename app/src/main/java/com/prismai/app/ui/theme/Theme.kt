package com.prismai.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val PrismColorScheme = darkColorScheme(
    primary = EmberRed,
    onPrimary = Color.White,
    primaryContainer = EmberDark,
    onPrimaryContainer = MoonMist,
    secondary = EmberAmber,
    onSecondary = NightBase,
    tertiary = SteelBlue,
    background = NightBase,
    onBackground = MoonMist,
    surface = NightSurface,
    onSurface = MoonMist,
    surfaceVariant = NightSurfaceHigh,
    onSurfaceVariant = MistGray,
    outline = NightOutline,
    error = EmberRed,
    onError = Color.White,
)

@Composable
fun PrismTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = PrismColorScheme,
        typography = PrismTypography,
        content = content,
    )
}
