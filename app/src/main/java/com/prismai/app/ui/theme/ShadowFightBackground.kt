package com.prismai.app.ui.theme

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable
fun ShadowFightBackground(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val transition = rememberInfiniteTransition(label = "shadow_bg")
    val drift by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 16_000, easing = LinearEasing),
        ),
        label = "drift",
    )

    Box(modifier = modifier.fillMaxSize()) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0xFF0B0B12), Color(0xFF171119), NightBase),
                    ),
                ),
        )
        Canvas(modifier = Modifier.fillMaxSize()) {
            val angle = drift * 2f * PI.toFloat()
            val emberCenter = Offset(
                x = size.width * (0.28f + 0.06f * sin(angle)),
                y = size.height * 0.14f + 8f * cos(angle),
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(EmberRed.copy(alpha = 0.10f), Color.Transparent),
                    center = emberCenter,
                    radius = size.width * 0.75f,
                ),
                radius = size.width * 0.75f,
                center = emberCenter,
            )
            val amberCenter = Offset(
                x = size.width * (0.78f + 0.05f * cos(angle)),
                y = size.height * 0.86f + 10f * sin(angle),
            )
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(EmberAmber.copy(alpha = 0.07f), Color.Transparent),
                    center = amberCenter,
                    radius = size.width * 0.65f,
                ),
                radius = size.width * 0.65f,
                center = amberCenter,
            )
        }
        content()
    }
}
