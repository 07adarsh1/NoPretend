import type { Detector } from '../types/index.js';
import { ClientOnlyStateDetector } from './client-only-state.detector.js';
import { HardcodedDataDetector } from './hardcoded-data.detector.js';
import { MockDataDetector } from './mock-data.detector.js';
import { PlaceholderActionDetector } from './placeholder-action.detector.js';
import { SimulatedSuccessDetector } from './simulated-success.detector.js';

export function createDefaultDetectors(): Detector[] {
  return [
    new MockDataDetector(),
    new HardcodedDataDetector(),
    new PlaceholderActionDetector(),
    new SimulatedSuccessDetector(),
    new ClientOnlyStateDetector()
  ];
}

export {
  MockDataDetector,
  HardcodedDataDetector,
  PlaceholderActionDetector,
  SimulatedSuccessDetector,
  ClientOnlyStateDetector
};
