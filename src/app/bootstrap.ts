import { registerBuiltinTools } from '@/tools';
import { registerBuiltinFeatures } from '@/features';
import { initPersistence } from '@/persistence/session';
import { registerCoreShortcuts } from './coreShortcuts';

export async function bootstrap(): Promise<void> {
  registerBuiltinTools();
  registerBuiltinFeatures();
  registerCoreShortcuts();
  await initPersistence();
}
