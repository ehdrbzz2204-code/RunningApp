package com.example.myapplication

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

@Composable
internal fun RunnerDialog(
    onDismissRequest: () -> Unit,
    title: @Composable () -> Unit,
    confirmButton: @Composable () -> Unit,
    text: (@Composable () -> Unit)? = null,
    dismissButton: (@Composable () -> Unit)? = null,
) {
    Dialog(onDismissRequest, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        BoxWithConstraints(Modifier.fillMaxWidth().padding(18.dp), contentAlignment = Alignment.Center) {
            val panelHeight = maxHeight
            MaterialTheme(colorScheme = lightColorScheme(
                primary = Ink, onPrimary = Paper, surface = Paper, onSurface = Ink,
                onSurfaceVariant = Muted, outline = Muted, secondaryContainer = Lime,
                onSecondaryContainer = Ink,
            )) {
                Surface(Modifier.widthIn(max = 440.dp).fillMaxWidth(), shape = RoundedCornerShape(26.dp), color = Paper) {
                    Column(Modifier.heightIn(max = panelHeight).verticalScroll(rememberScrollState()).padding(22.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Spacer(Modifier.size(36.dp, 5.dp).background(Lime, RoundedCornerShape(4.dp)))
                        ProvideTextStyle(MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.Bold), title)
                        if (text != null) Box(Modifier.heightIn(max = panelHeight * .55f)) { text() }
                        confirmButton()
                        if (dismissButton != null) Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { dismissButton() }
                    }
                }
            }
        }
    }
}

@Composable
internal fun DialogAction(onClick: () -> Unit, enabled: Boolean = true, content: @Composable RowScope.() -> Unit) {
    Button(onClick, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = enabled,
        shape = RoundedCornerShape(15.dp), content = content)
}
