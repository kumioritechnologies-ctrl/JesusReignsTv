import { useLocation } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { Button, ButtonLink, useToast } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { cn, errorMessage } from '@/lib/utils';
import { useIsFavourite, useSetFavourite } from '../queries';

/**
 * Save-to-favourites toggle. Signed-in members toggle instantly (optimistic);
 * visitors get a link to sign in that brings them straight back here.
 */
export function FavouriteButton({ videoId, videoTitle }: { videoId: string; videoTitle: string }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  const toast = useToast();
  const favourite = useIsFavourite(user ? videoId : undefined);
  const setFavourite = useSetFavourite();

  if (loading) {
    return (
      <Button variant="outline" disabled>
        <Bookmark className="h-4 w-4" aria-hidden="true" />
        Save
      </Button>
    );
  }

  if (!user) {
    const next = `${location.pathname}${location.search}`;
    return (
      <ButtonLink variant="outline" to={`/login?next=${encodeURIComponent(next)}`}>
        <Bookmark className="h-4 w-4" aria-hidden="true" />
        Sign in to save
      </ButtonLink>
    );
  }

  const saved = favourite.data === true;
  // While the saved state is loading the toggle waits; if it failed to load we still allow saving
  // (saving twice is harmless — the database treats it as already saved).
  const unknown = favourite.isLoading;

  const toggle = () => {
    const nextSaved = !saved;
    setFavourite.mutate(
      { videoId, saved: nextSaved },
      {
        onSuccess: () => toast.success(nextSaved ? `Saved “${videoTitle}” to your videos.` : 'Removed from your saved videos.'),
        onError: (err) => toast.error(`That did not save. ${errorMessage(err, 'Please try again.')}`),
      },
    );
  };

  return (
    <Button variant="outline" onClick={toggle} disabled={unknown} aria-pressed={saved} title={saved ? 'Remove from your saved videos' : 'Save to your videos'}>
      <Bookmark className={cn('h-4 w-4', saved && 'fill-current text-gold')} aria-hidden="true" />
      {saved ? 'Saved' : 'Save'}
    </Button>
  );
}
