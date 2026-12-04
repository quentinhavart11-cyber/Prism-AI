package com.prismai.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.navigation.compose.rememberNavController
import com.prismai.app.ui.navigation.PrismNavHost
import com.prismai.app.ui.theme.PrismTheme
import com.prismai.app.ui.theme.ShadowFightBackground
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PrismTheme {
                ShadowFightBackground {
                    val navController = rememberNavController()
                    PrismNavHost(navController = navController)
                }
            }
        }
    }
}
