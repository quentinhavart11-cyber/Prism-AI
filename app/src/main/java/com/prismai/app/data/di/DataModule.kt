package com.prismai.app.data.di

import android.content.Context
import androidx.room.Room
import com.prismai.app.data.local.db.ConversationDao
import com.prismai.app.data.local.db.MessageDao
import com.prismai.app.data.local.db.PrismDatabase
import com.prismai.app.data.local.settings.SettingsDataStore
import com.prismai.app.data.repository.ChatRepositoryImpl
import com.prismai.app.data.repository.SettingsRepositoryImpl
import com.prismai.app.domain.repository.ChatRepository
import com.prismai.app.domain.repository.SettingsRepository
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import kotlinx.serialization.json.Json
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object DataModule {

    @Provides
    @Singleton
    fun provideJson(): Json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        isLenient = true
    }

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): PrismDatabase =
        Room.databaseBuilder(context, PrismDatabase::class.java, "prism.db")
            .fallbackToDestructiveMigration()
            .build()

    @Provides
    fun provideConversationDao(database: PrismDatabase): ConversationDao = database.conversationDao()

    @Provides
    fun provideMessageDao(database: PrismDatabase): MessageDao = database.messageDao()

    @Provides
    @Singleton
    fun provideSettingsDataStore(@ApplicationContext context: Context): SettingsDataStore =
        SettingsDataStore(context)
}

@Module
@InstallIn(SingletonComponent::class)
abstract class RepositoryModule {

    @Binds
    @Singleton
    abstract fun bindChatRepository(impl: ChatRepositoryImpl): ChatRepository

    @Binds
    @Singleton
    abstract fun bindSettingsRepository(impl: SettingsRepositoryImpl): SettingsRepository
}
