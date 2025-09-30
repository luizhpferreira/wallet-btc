// src/services/bitcoinDataService.ts

import { blockchainInfoService, BlockchainInfoBalance, BlockchainInfoUTXO, BlockchainInfoTransaction, BlockchainInfoFees } from './blockchainInfoService';
import { electrumService, ElectrumUTXO, ElectrumTransaction, ElectrumFees } from './electrumService';
import { mempoolService, MempoolFees, MempoolUTXO, MempoolTransaction } from './mempoolService';

export interface UnifiedBalance {
  confirmed: number;
  unconfirmed: number;
  total: number;
  total_received: number;
  tx_count: number;
}

export interface UnifiedUTXO {
  txid: string;
  vout: number;
  value: number;
  script_pub_key: string;
  address: string;
  confirmations: number;
}

export interface UnifiedTransaction {
  txid: string;
  block_height: number;
  time: string;
  value: number;
  fee: number;
  confirmations: number;
}

export interface UnifiedFees {
  fastest_fee: number;
  half_hour_fee: number;
  hour_fee: number;
  economy_fee: number;
  minimum_fee: number;
}

export interface DataSource {
  name: string;
  priority: number;
  isAvailable: boolean;
  lastError?: string;
}

export class BitcoinDataService {
  private dataSources: DataSource[] = [
    { name: 'mempool.space', priority: 1, isAvailable: true }
  ];

  /**
   * Obtém saldo via mempool.space
   */
  async getBalance(address: string): Promise<UnifiedBalance> {
    try {
      // Mempool.space não fornece saldo direto, então vamos usar UTXOs
      const utxos = await mempoolService.getUTXOs(address);
      
      // Separar UTXOs confirmados e não confirmados
      const confirmedUtxos = utxos.filter(utxo => utxo.status.confirmed);
      const unconfirmedUtxos = utxos.filter(utxo => !utxo.status.confirmed);
      
      const confirmedValue = confirmedUtxos.reduce((sum, utxo) => sum + utxo.value, 0);
      const unconfirmedValue = unconfirmedUtxos.reduce((sum, utxo) => sum + utxo.value, 0);
      const totalValue = confirmedValue + unconfirmedValue;
      
      const unified: UnifiedBalance = {
        confirmed: confirmedValue,
        unconfirmed: unconfirmedValue,
        total: totalValue,
        total_received: totalValue, // Estimativa
        tx_count: utxos.length
      };
      
      return unified;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Falha ao obter saldo:', error);
      throw new Error('Falha ao obter saldo - mempool.space indisponível');
    }
  }

  /**
   * Obtém saldo de múltiplos endereços (para carteiras com vários endereços)
   */
  async getMultiAddressBalance(addresses: string[]): Promise<UnifiedBalance> {
    try {
      let totalConfirmed = 0;
      let totalUnconfirmed = 0;
      let totalTxCount = 0;
      
      // Consultar cada endereço
      for (const address of addresses) {
        const balance = await this.getBalance(address);
        
        totalConfirmed += balance.confirmed;
        totalUnconfirmed += balance.unconfirmed;
        totalTxCount += balance.tx_count;
        
      }
      
      const totalValue = totalConfirmed + totalUnconfirmed;
      
      const unified: UnifiedBalance = {
        confirmed: totalConfirmed,
        unconfirmed: totalUnconfirmed,
        total: totalValue,
        total_received: totalValue,
        tx_count: totalTxCount
      };
      
      return unified;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Falha ao obter saldo de múltiplos endereços:', error);
      throw new Error('Falha ao obter saldo de múltiplos endereços');
    }
  }

  /**
   * Obtém UTXOs com fallback entre APIs
   */
  async getUTXOs(address: string): Promise<UnifiedUTXO[]> {
    // Tentar blockchain.info primeiro
    try {
      const blockchainUTXOs = await blockchainInfoService.getUTXOs(address);
      const unified: UnifiedUTXO[] = blockchainUTXOs.map(utxo => ({
        txid: utxo.tx_hash_big_endian,
        vout: utxo.tx_output_n,
        value: utxo.value,
        script_pub_key: utxo.script,
        address: address,
        confirmations: utxo.confirmations
      }));
      
      return unified;
    } catch (error) {
      // Fallback para electrum
    }

    // Fallback para electrum
    try {
      const electrumUTXOs = await electrumService.getUTXOs(address);
      const unified: UnifiedUTXO[] = electrumUTXOs.map(utxo => ({
        txid: utxo.tx_hash,
        vout: utxo.tx_pos,
        value: utxo.value,
        script_pub_key: '', // Electrum não fornece script
        address: address,
        confirmations: utxo.height > 0 ? 1 : 0 // Simplificado
      }));
      
      return unified;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Todas as APIs falharam');
      throw new Error('Falha ao obter UTXOs - todas as fontes indisponíveis');
    }
  }

  /**
   * Obtém transações via mempool.space
   */
  async getTransactions(address: string, limit: number = 50): Promise<UnifiedTransaction[]> {
    try {
      const mempoolTxs = await mempoolService.getTransactions(address, limit);
      
      const unified: UnifiedTransaction[] = mempoolTxs.map(tx => ({
        txid: tx.txid,
        block_height: tx.status.block_height || 0,
        time: new Date(tx.status.block_time * 1000).toISOString(),
        value: this.calculateTransactionValue(tx, address),
        fee: tx.fee,
        confirmations: tx.status.confirmed ? (tx.status.block_height ? 1 : 0) : 0
      }));
      
      return unified;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Falha ao obter transações:', error);
      throw new Error('Falha ao obter transações - mempool.space indisponível');
    }
  }

  /**
   * Calcula o valor da transação para um endereço específico
   */
  private calculateTransactionValue(tx: any, address: string): number {
    try {
      let totalValue = 0;
      
      // Verificar outputs (recebidos)
      for (const output of tx.vout) {
        if (output.scriptpubkey_address === address) {
          totalValue += output.value;
        }
      }
      
      // Verificar inputs (enviados) - subtrair valores enviados
      for (const input of tx.vin) {
        if (input.prevout && input.prevout.scriptpubkey_address === address) {
          totalValue -= input.prevout.value;
        }
      }
      
      return totalValue;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Erro ao calcular valor da transação:', error);
      return 0;
    }
  }

  /**
   * Obtém taxas via mempool.space
   */
  async getFees(): Promise<UnifiedFees> {
    console.log('🔍 [BitcoinDataService] Buscando taxas via mempool.space...');
    
    try {
      const mempoolFees = await mempoolService.getFees();
      const unified: UnifiedFees = {
        fastest_fee: mempoolFees.fastestFee,
        half_hour_fee: mempoolFees.halfHourFee,
        hour_fee: mempoolFees.hourFee,
        economy_fee: mempoolFees.economyFee,
        minimum_fee: mempoolFees.minimumFee
      };
      
      console.log('✅ [BitcoinDataService] Taxas obtidas via mempool.space');
      return unified;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Falha ao obter taxas:', error);
      throw new Error('Falha ao obter taxas - mempool.space indisponível');
    }
  }

  /**
   * Transmite transação com fallback entre APIs
   */
  async broadcastTransaction(rawTransaction: string): Promise<string> {
    console.log('📡 [BitcoinDataService] Transmitindo transação com fallback...');
    
    // Tentar blockchain.info primeiro
    try {
      const result = await blockchainInfoService.broadcastTransaction(rawTransaction);
      console.log('✅ [BitcoinDataService] Transação transmitida via blockchain.info');
      return result;
    } catch (error) {
      console.log('⚠️ [BitcoinDataService] blockchain.info falhou, tentando electrum...');
    }

    // Fallback para electrum
    try {
      const result = await electrumService.broadcastTransaction(rawTransaction);
      console.log('✅ [BitcoinDataService] Transação transmitida via electrum');
      return result;
    } catch (error) {
      console.error('❌ [BitcoinDataService] Todas as APIs falharam');
      throw new Error('Falha ao transmitir transação - todas as fontes indisponíveis');
    }
  }

  /**
   * Valida endereço
   */
  async validateAddress(address: string): Promise<boolean> {
    try {
      return await blockchainInfoService.validateAddress(address);
    } catch (error) {
      // Fallback para validação local básica
      return this.isValidBitcoinAddress(address);
    }
  }

  /**
   * Validação básica de endereço Bitcoin
   */
  private isValidBitcoinAddress(address: string): boolean {
    const legacyRegex = /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/;
    const bech32Regex = /^bc1[a-z0-9]{39,59}$/;
    
    return legacyRegex.test(address) || bech32Regex.test(address);
  }

  /**
   * Health check da API
   */
  async healthCheck(): Promise<{ mempool: boolean }> {
    try {
      const isHealthy = await mempoolService.healthCheck();
      return { mempool: isHealthy };
    } catch (error) {
      console.error('❌ [BitcoinDataService] Health check failed:', error);
      return { mempool: false };
    }
  }

  /**
   * Obtém status das fontes de dados
   */
  getDataSourcesStatus(): DataSource[] {
    return this.dataSources;
  }
}

export const bitcoinDataService = new BitcoinDataService();
