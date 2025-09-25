import AsyncStorage from '@react-native-async-storage/async-storage';
import { bitcoinService } from './bitcoinService';

export interface WalletInfo {
  id: string;
  name: string;
  address: string;
  balance: number;
  isActive: boolean;
  createdAt: string;
  mnemonic: string;
}

export class MultiWalletService {
  private readonly STORAGE_KEY = 'multiple_wallets';
  private readonly ACTIVE_WALLET_KEY = 'active_wallet_id';

  // Salvar múltiplas carteiras
  async saveWallets(wallets: WalletInfo[]): Promise<void> {
    try {
      await AsyncStorage.setItem(this.STORAGE_KEY, JSON.stringify(wallets));
    } catch (error) {
      console.error('❌ Erro ao salvar múltiplas carteiras:', error);
      throw error;
    }
  }

  // Carregar múltiplas carteiras
  async loadWallets(): Promise<WalletInfo[]> {
    try {
      const walletsData = await AsyncStorage.getItem(this.STORAGE_KEY);
      if (walletsData) {
        const wallets = JSON.parse(walletsData);
        
        // Corrigir carteiras sem ID válido e nomes antigos
        const fixedWallets = wallets.map((wallet: any, index: number) => {
          let updatedWallet = { ...wallet };
          
          // Corrigir ID se necessário
          if (!wallet.id || wallet.id === 'undefined' || wallet.id === 'null') {
            updatedWallet.id = this.generateWalletId();
          }
          
          // Corrigir nome se for "Carteira Restaurada"
          if (wallet.name === 'Carteira Restaurada') {
            updatedWallet.name = `Carteira ${index + 1}`;
          }
          
          return updatedWallet;
        });
        
        // Carregar mnemonic individual para cada carteira
        const walletsWithMnemonic = await Promise.all(
          fixedWallets.map(async (wallet: WalletInfo) => {
            const mnemonic = await this.loadWalletMnemonic(wallet.id);
            return {
              ...wallet,
              mnemonic: mnemonic || wallet.mnemonic || ''
            };
          })
        );
        
        // Se houve correções, salvar de volta
        const needsUpdate = fixedWallets.some((wallet: WalletInfo, index: number) => 
          wallet.id !== wallets[index].id || wallet.name !== wallets[index].name
        );
        if (needsUpdate) {
          await this.saveWallets(fixedWallets);
        }
        
        return walletsWithMnemonic;
      }
      return [];
    } catch (error) {
      console.error('❌ Erro ao carregar múltiplas carteiras:', error);
      return [];
    }
  }

  // Adicionar nova carteira
  async addWallet(walletInfo: WalletInfo): Promise<void> {
    try {
      // Garantir que a carteira tenha um ID válido
      const walletWithId = {
        ...walletInfo,
        id: walletInfo.id || this.generateWalletId()
      };
      
      const existingWallets = await this.loadWallets();
      
      // Desativar todas as outras carteiras
      const updatedWallets = existingWallets.map(wallet => ({
        ...wallet,
        isActive: false
      }));
      
      // Adicionar nova carteira como ativa
      updatedWallets.push({
        ...walletWithId,
        isActive: true
      });
      
      await this.saveWallets(updatedWallets);
      await this.setActiveWallet(walletWithId.id);
      
      // Salvar as palavras-chave da nova carteira separadamente
      if (walletWithId.mnemonic) {
        await this.saveWalletMnemonic(walletWithId.id, walletWithId.mnemonic);
      }
    } catch (error) {
      console.error('❌ Erro ao adicionar carteira:', error);
      throw error;
    }
  }

  // Definir carteira ativa
  async setActiveWallet(walletId: string): Promise<void> {
    try {
      if (!walletId || walletId === 'undefined' || walletId === 'null') {
        throw new Error('ID da carteira inválido');
      }
      
      await AsyncStorage.setItem(this.ACTIVE_WALLET_KEY, walletId);
      
      // Atualizar status das carteiras
      const wallets = await this.loadWallets();
      const updatedWallets = wallets.map(wallet => ({
        ...wallet,
        isActive: wallet.id === walletId
      }));
      
      await this.saveWallets(updatedWallets);
    } catch (error) {
      console.error('❌ Erro ao definir carteira ativa:', error);
      throw error;
    }
  }

  // Obter carteira ativa
  async getActiveWallet(): Promise<WalletInfo | null> {
    try {
      const activeWalletId = await AsyncStorage.getItem(this.ACTIVE_WALLET_KEY);
      if (!activeWalletId) {
        return null;
      }
      
      const wallets = await this.loadWallets();
      const activeWallet = wallets.find(wallet => wallet.id === activeWalletId) || null;
      return activeWallet;
    } catch (error) {
      console.error('❌ Erro ao obter carteira ativa:', error);
      return null;
    }
  }

  // Migrar carteira atual para sistema de múltiplas carteiras
  async migrateCurrentWallet(): Promise<void> {
    try {
      const existingWallets = await this.loadWallets();
      
      // Se já existem carteiras, não migrar
      if (existingWallets.length > 0) {
        return;
      }
      
      // Verificar se há carteira atual
      const hasCurrentWallet = await bitcoinService.instance.hasWallet();
      if (!hasCurrentWallet) {
        return;
      }
      
      // Carregar carteira atual
      const currentWallet = await bitcoinService.instance.loadWallet();
      if (!currentWallet) {
        return;
      }
      
      // Criar WalletInfo da carteira atual
      const walletInfo: WalletInfo = {
        id: '1',
        name: 'Carteira 1',
        address: currentWallet.addresses?.bech32 || currentWallet.addresses?.p2pkh || 'N/A',
        balance: 0, // Será carregado do backend
        isActive: true,
        createdAt: new Date().toISOString(),
        mnemonic: currentWallet.mnemonic || ''
      };
      
      // Salvar como primeira carteira
      await this.saveWallets([walletInfo]);
      await this.setActiveWallet(walletInfo.id);
      
      // Salvar o mnemonic da primeira carteira separadamente
      if (walletInfo.mnemonic) {
        await this.saveWalletMnemonic(walletInfo.id, walletInfo.mnemonic);
      }
    } catch (error) {
      console.error('❌ Erro ao migrar carteira atual:', error);
      throw error;
    }
  }

  // Remover carteira
  async removeWallet(walletId: string): Promise<void> {
    try {
      const wallets = await this.loadWallets();
      const updatedWallets = wallets.filter(wallet => wallet.id !== walletId);
      
      // Se a carteira removida era ativa, ativar a primeira disponível
      if (updatedWallets.length > 0) {
        updatedWallets[0].isActive = true;
        await this.setActiveWallet(updatedWallets[0].id);
      }
      
      await this.saveWallets(updatedWallets);
    } catch (error) {
      console.error('❌ Erro ao remover carteira:', error);
      throw error;
    }
  }

  // Salvar mnemonic de uma carteira específica
  async saveWalletMnemonic(walletId: string, mnemonic: string): Promise<void> {
    try {
      const key = `wallet_mnemonic_${walletId}`;
      await AsyncStorage.setItem(key, mnemonic);
      console.log(`✅ [DEBUG] Mnemonic salvo para carteira ${walletId}`);
    } catch (error) {
      console.error('❌ Erro ao salvar mnemonic da carteira:', error);
      throw error;
    }
  }

  // Carregar mnemonic de uma carteira específica
  async loadWalletMnemonic(walletId: string): Promise<string | null> {
    try {
      const key = `wallet_mnemonic_${walletId}`;
      const mnemonic = await AsyncStorage.getItem(key);
      console.log(`🔍 [DEBUG] Mnemonic carregado para carteira ${walletId}:`, mnemonic ? 'EXISTE' : 'NÃO EXISTE');
      return mnemonic;
    } catch (error) {
      console.error('❌ Erro ao carregar mnemonic da carteira:', error);
      return null;
    }
  }

  // Obter carteira por ID
  async getWalletById(walletId: string): Promise<WalletInfo | null> {
    try {
      const wallets = await this.loadWallets();
      const wallet = wallets.find(w => w.id === walletId);
      return wallet || null;
    } catch (error) {
      console.error('❌ Erro ao obter carteira por ID:', error);
      return null;
    }
  }

  // Gerar ID único para nova carteira
  generateWalletId(): string {
    const id = Date.now().toString() + Math.random().toString(36).substr(2, 9);
    return id;
  }
}

export const multiWalletService = new MultiWalletService();
