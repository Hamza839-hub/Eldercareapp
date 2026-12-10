import { useRef, useState } from 'react';
import { Camera } from 'lucide-react';
import { apiCall } from '../api/client';
import { useApp } from '../state/AppProvider';
import { Avatar, Button, Modal } from './ui';

const SIZE = 320;

const initialsOf = (name: string) => name.trim().split(/\s+/).filter(Boolean).map((part) => part[0]!.toUpperCase()).slice(0, 2).join('') || '?';

/** Centre-crops the chosen picture to a square and shrinks it to a small JPEG data URL. */
function shrink(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const side = Math.min(image.naturalWidth, image.naturalHeight);
      const canvas = document.createElement('canvas');
      canvas.width = SIZE;
      canvas.height = SIZE;
      const context = canvas.getContext('2d');
      if (!context) return reject(new Error('This browser cannot read pictures'));
      context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.8));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That file is not a picture we can open'));
    };
    image.src = url;
  });
}

/** The signed-in person's avatar. Click it to add, change or remove a profile picture. Same for every role. */
export function ProfileButton({ size = 34 }: { size?: number }) {
  const { session } = useApp();
  const [open, setOpen] = useState(false);
  if (!session) return null;
  return (
    <>
      <button type="button" className="profile-btn" onClick={() => setOpen(true)} aria-label="Change profile picture" title="Change profile picture">
        <Avatar initials={initialsOf(session.name)} photo={session.photo} color="#3f8fd8" size={size} />
        <span className="profile-cam" aria-hidden="true"><Camera size={10} /></span>
      </button>
      {open && <ProfilePhotoModal onClose={() => setOpen(false)} />}
    </>
  );
}

function ProfilePhotoModal({ onClose }: { onClose: () => void }) {
  const { session, refreshSession } = useApp();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!session) return null;

  const save = async (photo: string | null) => {
    setBusy(true);
    setError('');
    const result = await apiCall('PUT', '/auth/me/photo', { photo });
    if (result.error) setError(result.error);
    else await refreshSession();
    setBusy(false);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) return setError('Choose a picture file (JPG, PNG or WebP).');
    try {
      await save(await shrink(file));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not use that picture');
    }
  };

  return (
    <Modal title="Profile picture" onClose={onClose}>
      <div className="photo-edit">
        <Avatar initials={initialsOf(session.name)} photo={session.photo} color="#3f8fd8" size={120} />
        <strong>{session.name}</strong>
        <p className="muted">Your family and care team see this picture next to your name.</p>
        {error && <p className="notice error-banner" role="alert">{error}</p>}
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => { void onFile(event.target.files?.[0]); event.target.value = ''; }} />
        <div className="photo-actions">
          <Button onClick={() => input.current?.click()} disabled={busy}>{busy ? 'Saving…' : session.photo ? 'Choose a new picture' : 'Upload a picture'}</Button>
          {session.photo && <Button variant="ghost" onClick={() => void save(null)} disabled={busy}>Remove picture</Button>}
          <Button variant="secondary" onClick={onClose}>Done</Button>
        </div>
      </div>
    </Modal>
  );
}
