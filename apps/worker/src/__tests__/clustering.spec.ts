import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clusterFindingsLocally,
  LocalClusterInputFinding,
} from '../clustering/localClusterer';

describe('@signal/worker — local 0-token semantic clustering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mengelompokkan 8 temuan berbahasa Indonesia ke dalam cluster tema yang akurat dengan 0 pemanggilan API eksternal', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const sampleFindings: LocalClusterInputFinding[] = [
      // Kelompok A: Keluhan biaya admin & potongan saldo bulanan (4 item)
      {
        code: 'FND-201',
        status: 'pain',
        keywordLabel: 'Biaya Admin & Potongan',
        quote: 'Potongan biaya admin bulanan terlalu besar sampai menguras saldo tabungan saya.',
      },
      {
        code: 'FND-202',
        status: 'pain',
        keywordLabel: 'Biaya Admin & Potongan',
        quote: 'Biaya admin transfer antar bank dan potongan saldo bulanan makin mahal sekarang.',
      },
      {
        code: 'FND-203',
        status: 'pain',
        keywordLabel: 'Biaya Admin & Potongan',
        quote: 'Kenapa ada potongan biaya admin bulanan lagi padahal saldo rekening jarang dipakai?',
      },
      {
        code: 'FND-204',
        status: 'workaround',
        keywordLabel: 'Biaya Admin & Potongan',
        quote: 'Terpaksa tarik semua saldo karena potongan biaya admin bulanan terlalu mahal.',
      },
      // Kelompok B: Keluhan kode OTP & verifikasi SMS gagal masuk (4 item)
      {
        code: 'FND-205',
        status: 'pain',
        keywordLabel: 'Kendala Kode OTP',
        quote: 'Kode OTP verifikasi SMS gagal masuk terus saat mau login ke aplikasi.',
      },
      {
        code: 'FND-206',
        status: 'pain',
        keywordLabel: 'Kendala Kode OTP',
        quote: 'Verifikasi login gagal karena kode OTP lewat SMS tidak kunjung masuk.',
      },
      {
        code: 'FND-207',
        status: 'pain',
        keywordLabel: 'Kendala Kode OTP',
        quote: 'Sudah kirim ulang berkali-kali tapi kode OTP SMS verifikasi tetap gagal masuk.',
      },
      {
        code: 'FND-208',
        status: 'workaround',
        keywordLabel: 'Kendala Kode OTP',
        quote: 'Saat kode OTP SMS gagal masuk waktu verifikasi login harus restart HP dulu.',
      },
    ];

    const result = await clusterFindingsLocally(sampleFindings, {
      modelPreference: 'tfidf-cosine',
      similarityThreshold: 0.25,
    });

    // Pastikan 0 panggilan jaringan / API eksternal
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.engine).toBe('tfidf-cosine');
    expect(result.clusters).toHaveLength(2);

    const adminCluster = result.clusters.find((c) =>
      c.findingIds.includes('FND-201')
    );
    const otpCluster = result.clusters.find((c) =>
      c.findingIds.includes('FND-205')
    );

    expect(adminCluster).toBeDefined();
    expect(otpCluster).toBeDefined();
    expect(adminCluster!.findingIds).toEqual([
      'FND-201',
      'FND-202',
      'FND-203',
      'FND-204',
    ]);
    expect(otpCluster!.findingIds).toEqual([
      'FND-205',
      'FND-206',
      'FND-207',
      'FND-208',
    ]);
    expect(adminCluster!.frequency).toBe(4);
    expect(otpCluster!.frequency).toBe(4);
  });
});
