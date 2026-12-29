import { createSlice, type PayloadAction } from '@reduxjs/toolkit';
import type { MeDto } from '../api/types';

export interface AuthState {
  status: 'loading' | 'anonymous' | 'authenticated';
  user: MeDto | null;
  error: string | null;
}

const initialState: AuthState = {
  status: 'loading',
  user: null,
  error: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    authResolved(state, action: PayloadAction<MeDto | null>) {
      state.status = action.payload ? 'authenticated' : 'anonymous';
      state.user = action.payload;
      state.error = null;
    },
    authFailed(state, action: PayloadAction<string>) {
      state.status = 'anonymous';
      state.user = null;
      state.error = action.payload;
    },
    signedOut(state) {
      state.status = 'anonymous';
      state.user = null;
      state.error = null;
    },
  },
});

export const { authResolved, authFailed, signedOut } = authSlice.actions;
export const authReducer = authSlice.reducer;
