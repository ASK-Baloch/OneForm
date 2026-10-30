const test=require('node:test');const assert=require('node:assert/strict');const lib=require('../lib');
test('normalizes valid US phone formats',()=>assert.equal(lib.normalizePhone('+1 (202) 555-0100'),'2025550100'));
test('limits the application to fictional test numbers',()=>{assert.equal(lib.isSyntheticPhone('2025550100'),true);assert.equal(lib.isSyntheticPhone('2025550199'),true);assert.equal(lib.isSyntheticPhone('2025559999'),false)});
test('mock scenarios distinguish blocked, review and cleared',()=>{assert.equal(lib.screenDemo('2025550101').result,'BLOCKED');assert.equal(lib.screenDemo('2025550102').result,'BLOCKED');assert.equal(lib.screenDemo('2025550103').result,'REVIEW_REQUIRED');assert.equal(lib.screenDemo('2025550104').result,'CLEARED')});
