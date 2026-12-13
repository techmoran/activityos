import {test} from 'node:test';import assert from 'node:assert/strict';
import {assertPostgresCapability} from './database-capability.mjs';
const available=()=>[{supportedFeatures:[{name:'OfferRestricted',status:'Disabled'}],supportedServerVersions:[{name:'17'}],supportedServerEditions:[{name:'Burstable',supportedServerSkus:[{name:'Standard_B1ms'}]}]}];
test('allows only the exact approved available database version and SKU',()=>assert.doesNotThrow(()=>assertPostgresCapability(available())));
test('rejects offer restrictions and empty or malformed capabilities',()=>{
 const restricted=available();restricted[0].supportedFeatures[0].status='Enabled';
 for(const value of [restricted,[],{},null])assert.throws(()=>assertPostgresCapability(value));
});
test('rejects missing or disabled server version and compute SKU',()=>{
 const missingVersion=available();missingVersion[0].supportedServerVersions=[];
 const disabledVersion=available();disabledVersion[0].supportedServerVersions[0].status='Disabled';
 const missingSku=available();missingSku[0].supportedServerEditions[0].supportedServerSkus=[];
 const disabledSku=available();disabledSku[0].supportedServerEditions[0].supportedServerSkus[0].status='Disabled';
 for(const value of [missingVersion,disabledVersion,missingSku,disabledSku])assert.throws(()=>assertPostgresCapability(value));
});
