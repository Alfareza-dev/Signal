import { describe, expect, it } from 'vitest';
import {
  buildAuthorFrequencyMap,
  calculateFindingScore,
  deduplicateFindings,
} from '../scoring';
import { Finding, ThresholdConfig } from '../types';

const SAMPLE_THRESHOLD_CONFIG: ThresholdConfig = {
  scoreThreshold: 12,
  parameters: [
    {
      id: 'p-kw',
      type: 'keyword',
      title: 'Kata Kunci Kritis',
      description: 'Mendeteksi kata kunci masalah kritis pada kutipan',
      points: 4,
      active: true,
      keywords: ['saldo kepotong', 'gagal transaksi', 'otp'],
    },
    {
      id: 'p-int',
      type: 'interactions',
      title: 'Interaksi Tinggi',
      description: 'Total interaksi melebihi batas minimum',
      points: 3,
      active: true,
      minInteractions: 200,
    },
    {
      id: 'p-ver',
      type: 'verified',
      title: 'Akun Terverifikasi',
      description: 'Penulis terverifikasi',
      points: 2,
      active: true,
    },
    {
      id: 'p-med',
      type: 'media',
      title: 'Sertaan Media',
      description: 'Menyertakan tangkapan layar / video',
      points: 2,
      active: true,
    },
    {
      id: 'p-tag',
      type: 'direct_tag',
      title: 'Tag Langsung',
      description: 'Menandai akun pantauan secara langsung',
      points: 3,
      active: true,
    },
    {
      id: 'p-rep',
      type: 'repeat_reporter',
      title: 'Pelapor Berulang',
      description: 'Penulis melapor >= 2 kali',
      points: 4,
      active: true,
    },
    {
      id: 'p-inactive',
      type: 'keyword',
      title: 'Parameter Nonaktif',
      description: 'Tidak dihitung ketika nonaktif',
      points: 99,
      active: false,
      keywords: ['saldo'],
    },
  ],
};

function makeFinding(overrides: Partial<Finding> & { id: string; quote: string }): Finding {
  return {
    id: overrides.id,
    keywordId: overrides.keywordId ?? 'kw-1',
    keywordLabel: overrides.keywordLabel ?? 'e-wallet',
    quote: overrides.quote,
    author: overrides.author ?? '@user_test',
    source: overrides.source ?? 'X / Twitter',
    referenceUrl: overrides.referenceUrl ?? 'https://x.com/test/1',
    createdAt: overrides.createdAt ?? '2026-12-01',
    status: overrides.status ?? 'Raw / Perlu Triage',
    labels: overrides.labels ?? [],
    likes: overrides.likes,
    shares: overrides.shares,
    comments: overrides.comments,
    interactions: overrides.interactions,
    isVerified: overrides.isVerified,
    hasMedia: overrides.hasMedia,
    isDirectTag: overrides.isDirectTag,
    mentionedAccount: overrides.mentionedAccount,
  };
}

describe('@signal/shared — scoring & deduplication', () => {
  describe('calculateFindingScore', () => {
    it('menghitung skor akurat dari kombinasi seluruh parameter aktif termasuk repeat_reporter', () => {
      const freqMap = buildAuthorFrequencyMap([
        { author: '@Rina_Putri' },
        { author: '  @rina_putri  ' },
        { author: '@other_user' },
      ]);

      expect(freqMap['@rina_putri']).toBe(2);

      const res = calculateFindingScore(
        {
          quote: 'Tolong cek @Signal_Pay kenapa saldo kepotong dua kali pas bayar QRIS?!',
          author: '@rina_putri',
          likes: 150,
          shares: 40,
          comments: 35, // total = 225 >= 200
          isVerified: true,
          hasMedia: true,
        },
        SAMPLE_THRESHOLD_CONFIG,
        ['@signal_pay', '@signal_cs'],
        freqMap
      );

      // keyword(4) + interactions(3) + verified(2) + media(2) + direct_tag(3) + repeat_reporter(4) = 18
      // parameter nonaktif (99) diabaikan
      expect(res.totalInteractions).toBe(225);
      expect(res.totalScore).toBe(18);
      expect(res.passedThreshold).toBe(true);
      expect(res.urgency).toBe('Tinggi');
      expect(res.breakdown.map((b) => b.points)).toEqual([4, 3, 2, 2, 3, 4]);
    });

    it('tidak memberi bonus repeat_reporter jika penulis baru muncul 1 kali dan interaksi di bawah batas', () => {
      const freqMap = buildAuthorFrequencyMap([{ author: '@single_user' }]);

      const res = calculateFindingScore(
        {
          quote: 'Kode OTP lama masuk sore ini.',
          author: '@single_user',
          likes: 10,
          shares: 2,
          comments: 3, // 15 < 200
          isVerified: false,
          hasMedia: false,
        },
        SAMPLE_THRESHOLD_CONFIG,
        ['@signal_pay'],
        freqMap
      );

      // Hanya keyword 'otp' (4 poin); threshold 12 -> 4 < 6 -> Rendah
      expect(res.totalScore).toBe(4);
      expect(res.passedThreshold).toBe(false);
      expect(res.urgency).toBe('Rendah');
    });
  });

  describe('deteksi isMentionCollection', () => {
    it('bernilai true otomatis saat totalScore >= scoreThreshold walau tanpa mention akun pantauan', () => {
      const highScoreConfig: ThresholdConfig = {
        scoreThreshold: 6,
        parameters: SAMPLE_THRESHOLD_CONFIG.parameters,
      };

      const res = calculateFindingScore(
        {
          quote: 'Gagal transaksi terus dari pagi padahal internet lancar.',
          author: '@anon',
          interactions: 350, // keyword(4) + interactions(3) = 7 >= 6
        },
        highScoreConfig,
        ['@signal_pay']
      );

      expect(res.totalScore).toBe(7);
      expect(res.passedThreshold).toBe(true);
      expect(res.isMentionCollection).toBe(true);
    });

    it('bernilai true otomatis saat menandai akun pantauan aktif meskipun totalScore < scoreThreshold', () => {
      const res = calculateFindingScore(
        {
          quote: 'Halo min @signal_cs mau tanya jam operasional layanan bantuan.',
          author: '@pelanggan_baru',
          interactions: 1,
        },
        SAMPLE_THRESHOLD_CONFIG, // threshold = 12, hanya direct_tag = 3
        ['@signal_cs']
      );

      expect(res.totalScore).toBe(3);
      expect(res.passedThreshold).toBe(false);
      expect(res.isMentionCollection).toBe(true);
    });

    it('bernilai false saat skor di bawah threshold dan tidak menandai akun pantauan', () => {
      const res = calculateFindingScore(
        {
          quote: 'Hari ini pakai aplikasi pembayaran digital lumayan lancar.',
          author: '@pengguna_biasa',
          interactions: 5,
        },
        SAMPLE_THRESHOLD_CONFIG,
        ['@signal_pay']
      );

      expect(res.totalScore).toBe(0);
      expect(res.isMentionCollection).toBe(false);
    });
  });

  describe('deduplicateFindings', () => {
    it('menyaring bersih kutipan duplikat meski berbeda spasi/huruf besar-kecil dan menjaga kode FND-xxx tetap unik', () => {
      const input: Finding[] = [
        makeFinding({
          id: 'FND-101',
          quote: 'Saldo kepotong dua kali saat bayar QRIS di kasir.',
        }),
        makeFinding({
          id: 'FND-102',
          quote: '  SALDO   kepotong dua kali\nsaat bayar qris di kasir.  ',
        }),
        makeFinding({
          id: 'FND-101', // duplikat ID tetapi kutipan berbeda -> harus dapat kode FND unik baru
          quote: 'Kode OTP SMS tidak kunjung masuk lebih dari 5 menit.',
        }),
        makeFinding({
          id: 'FND-105',
          quote: 'Biaya admin top up sekarang naik jadi 2500 rupiah.',
        }),
      ];

      const result = deduplicateFindings(input);

      expect(result).toHaveLength(3);
      const ids = result.map((f) => f.id);
      expect(new Set(ids).size).toBe(3);
      expect(ids).toEqual(['FND-101', 'FND-106', 'FND-105']);
      expect(result.map((f) => f.quote)).toEqual([
        'Saldo kepotong dua kali saat bayar QRIS di kasir.',
        'Kode OTP SMS tidak kunjung masuk lebih dari 5 menit.',
        'Biaya admin top up sekarang naik jadi 2500 rupiah.',
      ]);
    });
  });
});
