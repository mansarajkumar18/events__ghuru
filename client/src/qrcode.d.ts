declare module 'qrcode' {
  export interface QRCodeCreateOptions {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' | 'low' | 'medium' | 'quartile' | 'high';
    version?: number;
  }

  export interface QRCodeBitMatrix {
    size: number;
    data: Uint8Array;
    get(row: number, col: number): number;
  }

  export interface QRCodeResult {
    modules: QRCodeBitMatrix;
    version: number;
  }

  const QRCode: {
    create(text: string, options?: QRCodeCreateOptions): QRCodeResult;
  };

  export default QRCode;
}
