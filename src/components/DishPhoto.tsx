import { useEffect, useState } from 'react';
import { Utensils } from 'lucide-react';
import { getDishPhotoUrl } from '../lib/dishPhotos';
import { cn } from './ui';

export default function DishPhoto({ path, preview, title, className, fill = false }: { path?: string | null; preview?: string | null; title: string; className?: string; fill?: boolean }) {
  const [photo, setPhoto] = useState<{ path: string; url: string } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    const refresh = () => { if (path && !preview) void getDishPhotoUrl(path).then(url => { if (active) setPhoto({ path, url }); }).catch(() => { if (active) setFailed(true); }); };
    refresh();
    const timer = window.setInterval(refresh, 45 * 60 * 1000);
    return () => { active = false; window.clearInterval(timer); };
  }, [path, preview]);
  const url = preview ?? (photo && photo.path === path ? photo.url : null);
  return <div className={cn('relative grid w-full overflow-hidden place-items-center bg-gradient-to-br from-terra-50 to-cream-200 text-terra-500', !fill && 'aspect-[4/3]', className)}>
    {url && !failed ? <img src={url} alt={title} className={cn('absolute inset-0 size-full object-cover', fill && 'object-left')} onError={() => setFailed(true)} /> : <div className="text-center"><Utensils className="mx-auto size-10" aria-hidden="true" />{failed ? <p className="mt-2 text-xs text-ink-muted">Фото временно недоступно</p> : null}</div>}
  </div>;
}
