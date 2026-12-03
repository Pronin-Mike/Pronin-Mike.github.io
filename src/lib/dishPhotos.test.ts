// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ upload: vi.fn(), sign: vi.fn(), signMany: vi.fn(), getUser: vi.fn(), update: vi.fn(), eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: {
  auth: { getUser: mocks.getUser },
  storage: { from: vi.fn(() => ({ upload: mocks.upload, createSignedUrl: mocks.sign, createSignedUrls: mocks.signMany })) },
  from: vi.fn(() => ({ update: mocks.update }))
} }));
import { getDishPhotoUrl, prepareDishPhoto, uploadDishPhoto, validateDishPhoto } from './dishPhotos';

describe('recipe photo storage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null });
    mocks.upload.mockResolvedValue({ error: null });
    mocks.update.mockReturnValue({ eq: mocks.eq }); mocks.eq.mockReturnValue({ select: mocks.select });
    mocks.select.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.maybeSingle.mockResolvedValue({ data: { id: 'dish' }, error: null });
    mocks.sign.mockResolvedValue({ data: { signedUrl: 'https://signed.example/photo' }, error: null });
  });
  it('rejects unsupported, empty and oversized files', () => {
    expect(() => validateDishPhoto(new File(['x'], 'x.svg', { type: 'image/svg+xml' }))).toThrow('JPG');
    expect(() => validateDishPhoto(new File([], 'x.jpg', { type: 'image/jpeg' }))).toThrow('15 МБ');
    const huge = new File(['x'], 'x.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: 16 * 1024 * 1024 });
    expect(() => validateDishPhoto(huge)).toThrow('15 МБ');
    expect(() => validateDishPhoto(new File(['x'], 'x.png', { type: 'image/png' }))).not.toThrow();
  });
  it('uploads immutable JPEG then attaches the path to the recipe', async () => {
    const blob = new Blob(['jpeg'], { type: 'image/jpeg' });
    const path = await uploadDishPhoto('dish', blob);
    expect(path).toMatch(/^owner\/dish\/.*\.jpg$/);
    expect(mocks.upload).toHaveBeenCalledWith(path, blob, { contentType: 'image/jpeg', upsert: false });
    expect(mocks.update).toHaveBeenCalledWith({ image_path: path });
    expect(mocks.eq).toHaveBeenCalledWith('id', 'dish');
    expect(mocks.upload.mock.invocationCallOrder[0]).toBeLessThan(mocks.update.mock.invocationCallOrder[0]);
  });
  it('does not change the recipe when uploading fails', async () => {
    mocks.upload.mockResolvedValue({ error: { message: 'internal' } });
    await expect(uploadDishPhoto('dish', new Blob())).rejects.toThrow('Не удалось загрузить');
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('requires login and reports a missing or rejected recipe attachment', async () => {
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    await expect(uploadDishPhoto('dish', new Blob())).rejects.toThrow('Войдите');
    expect(mocks.upload).not.toHaveBeenCalled();
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(uploadDishPhoto('dish', new Blob())).rejects.toThrow('не удалось подтвердить');
  });
  it('uses expiring signed URLs rather than public bucket URLs', async () => {
    const path = 'unique-photo-sign-test';
    expect(await getDishPhotoUrl(path)).toBe('https://signed.example/photo');
    await getDishPhotoUrl(path);
    expect(mocks.sign).toHaveBeenCalledTimes(1);
    expect(mocks.sign).toHaveBeenCalledWith(path, 3600);
  });
  it('resizes to 1600px, converts to JPEG and releases its local URL', async () => {
    const revoke = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
    vi.stubGlobal('Image', class { src = ''; naturalWidth = 4000; naturalHeight = 3000; decode = vi.fn().mockResolvedValue(undefined); });
    const draw = vi.fn();
    const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ fillRect: vi.fn(), drawImage: draw } as unknown as CanvasRenderingContext2D);
    const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(new Blob(['jpeg'], { type: 'image/jpeg' })));
    expect((await prepareDishPhoto(new File(['data'], 'x.jpg', { type: 'image/jpeg' }))).type).toBe('image/jpeg');
    expect(draw.mock.calls[0].slice(1)).toEqual([0,0,1600,1200]);
    expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', .85);
    expect(revoke).toHaveBeenCalledWith('blob:test');
    context.mockRestore(); encode.mockRestore(); vi.unstubAllGlobals();
  });
});

it('batches simultaneous card photos and deduplicates in-flight paths', async () => {
  mocks.signMany.mockResolvedValue({data:[{path:'batch-a',signedUrl:'https://signed/a'},{path:'batch-b',signedUrl:'https://signed/b'}],error:null});
  const a=getDishPhotoUrl('batch-a'), duplicate=getDishPhotoUrl('batch-a'), b=getDishPhotoUrl('batch-b');
  expect(a).toBe(duplicate);
  expect(await Promise.all([a,b])).toEqual(['https://signed/a','https://signed/b']);
  expect(mocks.signMany).toHaveBeenCalledWith(['batch-a','batch-b'],3600);
  expect(await getDishPhotoUrl('batch-b')).toBe('https://signed/b');
});
it('one missing photo does not prevent other photos in its batch', async () => {
  mocks.signMany.mockResolvedValue({data:[{path:'partial-a',signedUrl:'https://signed/a'},{path:'partial-b',signedUrl:null,error:'not found'}],error:null});
  const results=await Promise.allSettled([getDishPhotoUrl('partial-a'),getDishPhotoUrl('partial-b')]);
  expect(results[0].status).toBe('fulfilled');expect(results[1].status).toBe('rejected');
});
