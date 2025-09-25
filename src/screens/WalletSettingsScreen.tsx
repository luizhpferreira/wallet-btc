import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  Modal,
} from 'react-native';
import { colors, spacing } from '../theme';
import { multiWalletService, WalletInfo } from '../services/multiWalletService';
import { bitcoinService } from '../services/bitcoinService';
import { Ionicons } from '@expo/vector-icons';
import { useDeviceInfo } from '../hooks/useDeviceInfo';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';

interface WalletSettingsScreenProps {
  navigation: any;
  route: any;
}

export const WalletSettingsScreen: React.FC<WalletSettingsScreenProps> = ({ navigation, route }) => {
  const [walletInfo, setWalletInfo] = useState<WalletInfo | null>(null);
  const [walletDetails, setWalletDetails] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [isDeleting, setIsDeleting] = useState(false);
  const [balance, setBalance] = useState(0);
  const [backendAvailable, setBackendAvailable] = useState(false);
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [mnemonicWords, setMnemonicWords] = useState<string[]>([]);
  const deviceInfo = useDeviceInfo();

  const walletId = route?.params?.walletId;

  useEffect(() => {
    const loadWallet = async () => {
      if (!walletId) {
        Alert.alert('Erro', 'ID da carteira não fornecido.');
        navigation.goBack();
        return;
      }
      try {
        setLoading(true);
        const loadedWallet = await multiWalletService.getWalletById(walletId);
        if (loadedWallet) {
          setWalletInfo(loadedWallet);
          
          // Carregar detalhes da carteira (endereços, saldo, etc.)
          try {
            const mnemonic = await multiWalletService.loadWalletMnemonic(walletId);
            if (mnemonic) {
              const restoredWallet = await bitcoinService.instance.restoreWallet(mnemonic);
              if (restoredWallet) {
                setWalletDetails(restoredWallet);
                
                // Carregar saldo se backend estiver disponível
                const isAvailable = await bitcoinService.instance.isBackendAvailable();
                setBackendAvailable(isAvailable);
                
                if (isAvailable) {
                  const walletAddress = restoredWallet.addresses.bech32 || restoredWallet.addresses.p2pkh || restoredWallet.addresses.p2sh;
                  if (walletAddress) {
                    const addressBalance = await bitcoinService.instance.getAddressBalance(walletAddress);
                    const balanceInBTC = addressBalance.balance / 100000000;
                    setBalance(balanceInBTC);
                  }
                }
              }
            }
          } catch (error) {
            console.error('Erro ao carregar detalhes da carteira:', error);
            // Não mostrar erro aqui, apenas continuar sem os detalhes
          }
        } else {
          Alert.alert('Erro', 'Carteira não encontrada.');
          navigation.goBack();
        }
      } catch (error) {
        console.error('Erro ao carregar informações da carteira:', error);
        Alert.alert('Erro', 'Não foi possível carregar as informações da carteira.');
        navigation.goBack();
      } finally {
        setLoading(false);
      }
    };
    loadWallet();
  }, [walletId]);

  const handleBackupWallet = async () => {
    if (!walletInfo) return;

    try {
      const mnemonic = await multiWalletService.loadWalletMnemonic(walletInfo.id);

      if (!mnemonic) {
        Alert.alert('Erro', `Palavras-chave da ${walletInfo.name} não encontradas`);
        return;
      }

      // Separar as palavras e mostrar no modal
      const words = mnemonic.split(' ');
      setMnemonicWords(words);
      setShowBackupModal(true);
    } catch (error) {
      console.error('Erro ao carregar palavras-chave:', error);
      Alert.alert('Erro', 'Não foi possível carregar as palavras-chave');
    }
  };

  const handleExportBackup = async () => {
    if (!walletInfo || !mnemonicWords.length) return;

    try {
      const mnemonic = mnemonicWords.join(' ');
      const backupText = `Backup da Carteira Bitcoin - ${walletInfo.name}\n\nPalavras-chave:\n${mnemonic}`;

      const fileName = `backup-${walletInfo.name.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}.txt`;
      const fileUri = `${FileSystem.documentDirectory}${fileName}`;

      await FileSystem.writeAsStringAsync(fileUri, backupText, {
        encoding: FileSystem.EncodingType.UTF8,
      });

      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(fileUri, {
          mimeType: 'text/plain',
          dialogTitle: `Backup da ${walletInfo.name}`,
        });
      } else {
        await Clipboard.setStringAsync(backupText);
        Alert.alert('Backup Copiado', `As palavras-chave da ${walletInfo.name} foram copiadas para a área de transferência`);
      }
    } catch (error) {
      console.error('Erro ao exportar backup:', error);
      Alert.alert('Erro', 'Não foi possível exportar o backup');
    }
  };

  const handleCopyMnemonic = async () => {
    if (!mnemonicWords.length) return;

    try {
      const mnemonic = mnemonicWords.join(' ');
      await Clipboard.setStringAsync(mnemonic);
      Alert.alert('Copiado', 'Palavras-chave copiadas para a área de transferência');
    } catch (error) {
      Alert.alert('Erro', 'Não foi possível copiar as palavras-chave');
    }
  };

  const handleDeleteWallet = async () => {
    if (!walletInfo) return;

    Alert.alert(
      'Deletar Carteira',
      `Tem certeza que deseja deletar a ${walletInfo.name}? Esta ação não pode ser desfeita.`,
      [
        {
          text: 'Cancelar',
          style: 'cancel',
        },
        {
          text: 'Deletar',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsDeleting(true);
              await multiWalletService.removeWallet(walletInfo.id);

              if (walletInfo.isActive) {
                const remainingWallets = await multiWalletService.loadWallets();
                if (remainingWallets.length > 0) {
                  await multiWalletService.setActiveWallet(remainingWallets[0].id);
                  // No need to restore global bitcoinService here, it will be handled on BitcoinScreen load
                } else {
                  await bitcoinService.instance.deleteWallet();
                }
              }
              Alert.alert('Sucesso', 'Carteira deletada com sucesso');
              // Navegar diretamente para BitcoinScreen
              navigation.navigate('Bitcoin');
            } catch (error) {
              console.error('Erro ao deletar carteira:', error);
              Alert.alert('Erro', 'Falha ao deletar carteira');
            } finally {
              setIsDeleting(false);
            }
          },
        },
      ]
    );
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary.main} />
          <Text style={styles.loadingText}>Carregando configurações...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!walletInfo) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>Carteira não encontrada</Text>
          <TouchableOpacity
            style={styles.errorButton}
            onPress={() => navigation.goBack()}
          >
            <Text style={styles.errorButtonText}>Voltar</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  const formatAddress = (address: string) => {
    if (address.length > 20) {
      return `${address.slice(0, 10)}...${address.slice(-10)}`;
    }
    return address;
  };

  const handleCopy = async (text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      Alert.alert('Copiado', 'Endereço copiado para a área de transferência');
    } catch (e) {
      Alert.alert('Erro', 'Não foi possível copiar o endereço');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={colors.text.primary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Configurações da Carteira</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView style={styles.content}>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Informações da Carteira</Text>
          <View style={styles.infoItem}>
            <Text style={styles.infoLabel}>Nome:</Text>
            <Text style={styles.infoValue}>{walletInfo.name}</Text>
          </View>
          <View style={styles.infoItem}>
            <Text style={styles.infoLabel}>Status:</Text>
            <Text style={styles.infoValue}>{walletInfo.isActive ? 'Ativa' : 'Inativa'}</Text>
          </View>
          <View style={styles.infoItem}>
            <Text style={styles.infoLabel}>Criada em:</Text>
            <Text style={styles.infoValue}>{new Date(walletInfo.createdAt).toLocaleDateString()}</Text>
          </View>
          {walletDetails && (
            <>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Endereço Bech32:</Text>
                <TouchableOpacity onPress={() => handleCopy(walletDetails.addresses.bech32)}>
                  <Text style={[styles.infoValue, styles.copyableText]}>
                    {formatAddress(walletDetails.addresses.bech32)}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Endereço P2PKH:</Text>
                <TouchableOpacity onPress={() => handleCopy(walletDetails.addresses.p2pkh)}>
                  <Text style={[styles.infoValue, styles.copyableText]}>
                    {formatAddress(walletDetails.addresses.p2pkh)}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.infoItem}>
                <Text style={styles.infoLabel}>Endereço P2SH:</Text>
                <TouchableOpacity onPress={() => handleCopy(walletDetails.addresses.p2sh)}>
                  <Text style={[styles.infoValue, styles.copyableText]}>
                    {formatAddress(walletDetails.addresses.p2sh)}
                  </Text>
                </TouchableOpacity>
              </View>
              {backendAvailable && (
                <View style={styles.infoItem}>
                  <Text style={styles.infoLabel}>Saldo:</Text>
                  <Text style={styles.infoValue}>
                    {balance > 0 ? `${balance.toFixed(8)} BTC` : '0 BTC'}
                  </Text>
                </View>
              )}
            </>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardTitle}>Ações da Carteira</Text>
          <TouchableOpacity style={styles.actionItem} onPress={handleBackupWallet}>
            <Ionicons name="download-outline" size={20} color={colors.primary.main} />
            <Text style={styles.actionText}>Fazer Backup (Palavras-chave)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionItem, styles.deleteActionItem]}
            onPress={handleDeleteWallet}
            disabled={isDeleting}
          >
            <Ionicons name="trash-outline" size={20} color="#e74c3c" />
            <Text style={[styles.actionText, styles.deleteActionText]}>
              {isDeleting ? 'Deletando...' : 'Deletar Carteira'}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* Modal de Backup das Palavras-chave */}
      <Modal
        visible={showBackupModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowBackupModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Backup da Carteira</Text>
              <TouchableOpacity
                style={styles.closeButton}
                onPress={() => setShowBackupModal(false)}
              >
                <Ionicons name="close" size={24} color={colors.text.primary} />
              </TouchableOpacity>
            </View>

            <View style={styles.modalBody}>
              <Text style={styles.warningText}>
                ⚠️ IMPORTANTE: Escreva estas palavras em um papel e guarde em local seguro.
                Nunca compartilhe estas palavras com ninguém.
              </Text>

              <View style={styles.mnemonicContainer}>
                <Text style={styles.mnemonicTitle}>Palavras-chave:</Text>
                <View style={styles.wordsGrid}>
                  {mnemonicWords.map((word, index) => (
                    <View key={index} style={styles.wordItem}>
                      <Text style={styles.wordNumber}>{index + 1}</Text>
                      <Text style={styles.wordText}>{word}</Text>
                    </View>
                  ))}
                </View>
              </View>

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={[styles.modalButton, styles.copyButton]}
                  onPress={handleCopyMnemonic}
                >
                  <Ionicons name="copy-outline" size={20} color={colors.text.onPrimary} />
                  <Text style={styles.modalButtonText}>Copiar</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.modalButton, styles.exportButton]}
                  onPress={handleExportBackup}
                >
                  <Ionicons name="download-outline" size={20} color={colors.text.onPrimary} />
                  <Text style={styles.modalButtonText}>Exportar</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background.primary,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
    backgroundColor: colors.background.secondary,
  },
  backButton: {
    padding: spacing.sm,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text.primary,
  },
  headerSpacer: {
    width: 40,
  },
  content: {
    flex: 1,
    padding: spacing.lg,
  },
  card: {
    backgroundColor: colors.background.secondary,
    borderRadius: 12,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  infoItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.text.secondary,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text.primary,
  },
  actionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  actionText: {
    fontSize: 16,
    color: colors.text.primary,
    marginLeft: spacing.md,
    fontWeight: '500',
  },
  deleteActionItem: {
    borderBottomWidth: 0,
    marginTop: spacing.md,
  },
  deleteActionText: {
    color: '#e74c3c',
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: spacing.md,
    fontSize: 16,
    color: colors.text.secondary,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  errorText: {
    fontSize: 16,
    color: colors.text.primary,
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  errorButton: {
    backgroundColor: colors.primary.main,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
    borderRadius: 25,
  },
  errorButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
  copyableText: {
    color: colors.primary.main,
    textDecorationLine: 'underline',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalContent: {
    backgroundColor: colors.background.secondary,
    borderRadius: 16,
    width: '100%',
    maxHeight: '80%',
    borderWidth: 1,
    borderColor: colors.border.light,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.light,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text.primary,
  },
  closeButton: {
    padding: spacing.sm,
  },
  modalBody: {
    padding: spacing.lg,
  },
  warningText: {
    fontSize: 14,
    color: '#e67e22',
    backgroundColor: '#fef9e7',
    padding: spacing.md,
    borderRadius: 8,
    marginBottom: spacing.lg,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: '#f39c12',
  },
  mnemonicContainer: {
    marginBottom: spacing.lg,
  },
  mnemonicTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.primary,
    marginBottom: spacing.md,
  },
  wordsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  wordItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background.primary,
    padding: spacing.sm,
    marginBottom: spacing.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.light,
    width: '48%',
  },
  wordNumber: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text.secondary,
    marginRight: spacing.sm,
    minWidth: 20,
  },
  wordText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text.primary,
    flex: 1,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  modalButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: 8,
    gap: spacing.sm,
  },
  copyButton: {
    backgroundColor: colors.primary.main,
  },
  exportButton: {
    backgroundColor: '#27ae60',
  },
  modalButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text.onPrimary,
  },
});
