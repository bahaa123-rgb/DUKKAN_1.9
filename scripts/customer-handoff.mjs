#!/usr/bin/env node
// One-command customer handoff audit. External credentials and physical hardware
// cannot be inferred, so they are reported explicitly and can be enforced by flags.
import { runGoLiveAudit } from './go-live-audit.mjs';

function hasFlag(name) {
  return process.argv.includes(name);
}

const strict = process.argv.includes('--strict');
const hardwareOk = hasFlag('--hardware-ok');
const credentialsOk = hasFlag('--credentials-ok');
const backupRestoreOk = hasFlag('--backup-restored');
const domainOk = hasFlag('--domain-ok');

const result = await runGoLiveAudit(process.env);
const failures = [];

console.log('=== فحص تسليم العميل — دكان ERP ===');
console.log(`[${result.packaging.ok ? 'نجح' : 'فشل'}] حزمة البرنامج وخطط التسليم`);
console.log(`[${result.disasterRecovery.ok ? 'نجح' : 'فشل'}] النسخ والاستعادة الاختبارية`);
console.log(`[${result.integrations.readyCount}/${result.integrations.totalCount}] تكاملات مهيأة`);

if (!result.packaging.ok) failures.push('حزمة التسليم ناقصة');
if (!result.disasterRecovery.ok) failures.push('فشل اختبار النسخ والاستعادة');
if (strict && result.integrations.criticalMissing > 0 && !credentialsOk) {
  failures.push(`اعتماد Paymob/ETA/WhatsApp ناقص (${result.integrations.criticalMissing})`);
}
if (strict && !hardwareOk) failures.push('لم يتم اعتماد الأجهزة الميدانية');
if (strict && !backupRestoreOk) failures.push('لم يتم اختبار استعادة نسخة احتياطية لدى العميل');
if (strict && !domainOk) failures.push('لم يتم اعتماد DNS وHTTPS عند الحاجة');

console.log('\nحالات الحقول الميدانية:');
console.log(`- الأجهزة والطابعة والباركود والميزان: ${hardwareOk ? 'معتمد' : 'يتطلب اختبارًا ميدانيًا'}`);
console.log(`- الحسابات الخارجية ومفاتيح التكامل: ${credentialsOk ? 'معتمد' : 'يتطلب اعتمادًا من العميل/مزود الخدمة'}`);
console.log(`- تجربة استعادة النسخة الاحتياطية: ${backupRestoreOk ? 'معتمدة' : 'مطلوبة قبل التسليم النهائي'}`);
console.log(`- DNS وHTTPS والرابط العام: ${domainOk ? 'معتمد' : 'يحتاج اعتمادًا عند التشغيل عن بُعد'}`);

if (failures.length) {
  console.log('\nفشل التسليم:');
  for (const failure of failures) console.log(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log('\nنجح الفحص الآلي المطبق؛ البيانات الخارجية والأجهزة تبقى مشمولة في الاعتماد الميداني أعلاه.');
}
