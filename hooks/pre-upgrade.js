#!/usr/bin/env node

import { snapshotUpgradeData } from './upgrade-data.js';

snapshotUpgradeData();
console.log('[pre-upgrade] Pages data snapshot saved');
