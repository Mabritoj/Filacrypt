import { useQueryClient } from '@tanstack/react-query';
import { signOut } from 'aws-amplify/auth';
import { useNavigate } from 'react-router-dom';
import { dropKeptChat } from '../api/keptChat';
import { dropKeptModels } from '../api/keptModels';

/**
 * Signs out and goes to the landing page. Everything fetched for this person
 * is dropped on the way, so whoever signs in next never sees it.
 */
export function useSignOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  return async () => {
    try {
      await signOut();
    } catch (err) {
      console.error('signOut failed', err);
      return;
    }
    // Leave first: a page that's still open would fetch it all again.
    await navigate('/');
    queryClient.clear();
    dropKeptChat();
    await dropKeptModels();
  };
}
