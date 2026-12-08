import { create } from "zustand";

interface UiState {
  apiKeyDialogOpen: boolean;
  settingsDialogOpen: boolean;
  openApiKeyDialog: () => void;
  closeApiKeyDialog: () => void;
  openSettingsDialog: () => void;
  closeSettingsDialog: () => void;
}

export const useUiStore = create<UiState>()((set) => ({
  apiKeyDialogOpen: false,
  settingsDialogOpen: false,
  openApiKeyDialog: () => set({ apiKeyDialogOpen: true }),
  closeApiKeyDialog: () => set({ apiKeyDialogOpen: false }),
  openSettingsDialog: () => set({ settingsDialogOpen: true }),
  closeSettingsDialog: () => set({ settingsDialogOpen: false }),
}));
