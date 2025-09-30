// src/services/mempoolService.ts

import axios, { AxiosInstance } from 'axios';

export interface MempoolFees {
  fastestFee: number;
  halfHourFee: number;
  hourFee: number;
  economyFee: number;
  minimumFee: number;
}

export interface MempoolUTXO {
  txid: string;
  vout: number;
  value: number;
  status: {
    confirmed: boolean;
    block_height: number;
    block_hash: string;
    block_time: number;
  };
}

export interface MempoolTransaction {
  txid: string;
  version: number;
  locktime: number;
  vin: Array<{
    txid: string;
    vout: number;
    prevout: {
      scriptpubkey: string;
      scriptpubkey_asm: string;
      scriptpubkey_type: string;
      scriptpubkey_address: string;
      value: number;
    };
    scriptsig: string;
    scriptsig_asm: string;
    witness: string[];
    is_coinbase: boolean;
    sequence: number;
  }>;
  vout: Array<{
    value: number;
    n: number;
    scriptpubkey: string;
    scriptpubkey_asm: string;
    scriptpubkey_type: string;
    scriptpubkey_address: string;
  }>;
  size: number;
  weight: number;
  fee: number;
  status: {
    confirmed: boolean;
    block_height: number;
    block_hash: string;
    block_time: number;
  };
}

export class MempoolService {
  private api: AxiosInstance;
  private readonly BASE_URL = 'https://mempool.space/api';

  constructor() {
    this.api = axios.create({
      baseURL: this.BASE_URL,
      timeout: 5000, // Reduzido para 5 segundos
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; ChargeWallet/1.0.0)'
      }
    });

    // Interceptor para tratar erros
    this.api.interceptors.response.use(
      (response) => response,
      (error) => {
        console.error('Mempool.space API Error:', error.response?.data || error.message);
        return Promise.reject(error);
      }
    );
  }

  /**
   * Obtém taxas recomendadas
   */
  async getFees(): Promise<MempoolFees> {
    try {
      const response = await this.api.get('/v1/fees/recommended');
      
      const fees: MempoolFees = {
        fastestFee: response.data.fastestFee,
        halfHourFee: response.data.halfHourFee,
        hourFee: response.data.hourFee,
        economyFee: response.data.economyFee,
        minimumFee: response.data.economyFee // Usar economy como minimum
      };

      return fees;
    } catch (error: any) {
      console.error('❌ [Mempool.space] Erro ao buscar taxas:', error);
      throw new Error('Falha ao obter taxas do mempool.space');
    }
  }

  /**
   * Obtém UTXOs de um endereço
   */
  async getUTXOs(address: string): Promise<MempoolUTXO[]> {
    try {
      const response = await this.api.get(`/address/${address}/utxo`);
      
      const utxos: MempoolUTXO[] = response.data.map((utxo: any) => ({
        txid: utxo.txid,
        vout: utxo.vout,
        value: utxo.value,
        status: {
          confirmed: utxo.status?.confirmed || false,
          block_height: utxo.status?.block_height || 0,
          block_hash: utxo.status?.block_hash || '',
          block_time: utxo.status?.block_time || 0
        }
      }));

      return utxos;
    } catch (error: any) {
      console.error('❌ [Mempool.space] Erro ao buscar UTXOs:', error);
      return [];
    }
  }

  /**
   * Obtém transações de um endereço
   */
  async getTransactions(address: string, limit: number = 50): Promise<MempoolTransaction[]> {
    try {
      const response = await this.api.get(`/address/${address}/txs`);
      
      const transactions: MempoolTransaction[] = response.data
        .slice(0, limit)
        .map((tx: any) => ({
          txid: tx.txid,
          version: tx.version,
          locktime: tx.locktime,
          vin: tx.vin,
          vout: tx.vout,
          size: tx.size,
          weight: tx.weight,
          fee: tx.fee,
          status: {
            confirmed: tx.status.confirmed,
            block_height: tx.status.block_height,
            block_hash: tx.status.block_hash,
            block_time: tx.status.block_time
          }
        }));

      return transactions;
    } catch (error: any) {
      console.error('❌ [Mempool.space] Erro ao buscar transações:', error);
      throw new Error('Falha ao obter transações do mempool.space');
    }
  }

  /**
   * Transmite uma transação para a rede
   */
  async broadcastTransaction(rawTransaction: string): Promise<string> {
    try {
      const response = await this.api.post('/tx', rawTransaction, {
        headers: {
          'Content-Type': 'text/plain'
        }
      });
      
      return response.data;
    } catch (error: any) {
      console.error('❌ [Mempool.space] Erro ao transmitir transação:', error);
      throw new Error('Falha ao transmitir transação via mempool.space');
    }
  }

  /**
   * Health check
   */
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.api.get('/blocks/tip/height');
      return response.status === 200;
    } catch (error) {
      console.error('❌ [Mempool.space] Health check failed:', error);
      return false;
    }
  }
}

export const mempoolService = new MempoolService();
