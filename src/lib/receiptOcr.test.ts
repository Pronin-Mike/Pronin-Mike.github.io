import { describe, expect, it } from 'vitest';
import { enhanceReceiptPixels } from './receiptOcr';
describe('предобработка чека', () => {
  it('осветляет тёмный фон и сохраняет контраст мелкого текста', () => {
    const data = new Uint8ClampedArray(64*64*4);
    for(let i=0;i<data.length;i+=4) { data[i]=data[i+1]=data[i+2]=120; data[i+3]=255; }
    const ink=(32*64+32)*4; data[ink]=data[ink+1]=data[ink+2]=20;
    enhanceReceiptPixels(data,64,64);
    expect(data[0]).toBeGreaterThan(230); expect(data[ink]).toBeLessThan(60); expect(data[ink+3]).toBe(255);
  });
  it('подавляет слабый шум без размытия чёрных штрихов', () => {
    const data = new Uint8ClampedArray(64*64*4);
    for(let i=0;i<data.length;i+=4) { const value=i%8===0?230:240; data[i]=data[i+1]=data[i+2]=value; data[i+3]=255; }
    enhanceReceiptPixels(data,64,64);
    expect(Math.abs(data[100*4]-data[101*4])).toBeLessThan(10);
  });
});
