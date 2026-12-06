import toast from 'react-hot-toast';
import { authAPI } from '@/lib/api';
import { useAuthStore } from '@/store/authStore';

export async function signOut() {
  let failed = false;

  try {
    await authAPI.logout();
  } catch {
    failed = true;
  } finally {
    useAuthStore.getState().clearAuth();
  }

  if (failed) {
    toast.error('Signed out on this device, but the server could not confirm session revocation. Please reconnect and sign in again.');
  }
}
