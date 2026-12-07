#!/usr/bin/env node

import { restoreUpgradeData } from './upgrade-data.js';

restoreUpgradeData();
console.log('[rollback] Pages data restored');
