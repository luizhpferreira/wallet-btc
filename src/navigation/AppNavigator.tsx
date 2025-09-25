import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import { BitcoinScreen } from '../screens/BitcoinScreen';
import { CreateWalletScreen } from '../screens/CreateWalletScreen';
import { RestoreWalletScreen } from '../screens/RestoreWalletScreen';
import { WalletHomeScreen } from '../screens/WalletHomeScreen';
import { ReceiveBitcoinScreen } from '../screens/ReceiveBitcoinScreen';
import { SendBitcoinScreen } from '../screens/SendBitcoinScreen';
import { BitcoinPreferencesScreen } from '../screens/BitcoinPreferencesScreen';
import { BackupWalletScreen } from '../screens/BackupWalletScreen';
import { WalletManagerScreen } from '../screens/WalletManagerScreen';
import { QRCodeScannerScreen } from '../screens/QRCodeScannerScreen';
import { WalletDetailScreen } from '../screens/WalletDetailScreen';
import { WalletSettingsScreen } from '../screens/WalletSettingsScreen';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';

const Stack = createStackNavigator();

const LoadingScreen = () => (
  <View style={styles.loadingContainer}>
    <ActivityIndicator size="large" color="#3498db" />
    <Text style={styles.loadingText}>Carregando...</Text>
  </View>
);

export const AppNavigator = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator
        screenOptions={{
          headerShown: false,
        }}
      >
        <Stack.Screen name="Bitcoin" component={BitcoinScreen} />
        <Stack.Screen name="CreateWallet" component={CreateWalletScreen} />
        <Stack.Screen name="RestoreWallet" component={RestoreWalletScreen} />
        <Stack.Screen name="WalletHome" component={WalletHomeScreen} />
        <Stack.Screen name="ReceiveBitcoin" component={ReceiveBitcoinScreen} />
        <Stack.Screen name="SendBitcoin" component={SendBitcoinScreen} />
        <Stack.Screen name="BitcoinPreferences" component={BitcoinPreferencesScreen} />
        <Stack.Screen name="BackupWallet" component={BackupWalletScreen} />
        <Stack.Screen name="WalletManager" component={WalletManagerScreen} />
        <Stack.Screen name="QRCodeScanner" component={QRCodeScannerScreen} />
        <Stack.Screen name="WalletDetail" component={WalletDetailScreen} />
        <Stack.Screen name="WalletSettings" component={WalletSettingsScreen} />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#f8f9fa',
  },
  loadingText: {
    marginTop: 16,
    fontSize: 16,
    color: '#7f8c8d',
  },
});
