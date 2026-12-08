/// <reference lib="webworker" />
/** Web worker that hosts the web-llm engine, so inference never blocks the editor's main thread. */
import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm';

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => handler.onmessage(msg);
