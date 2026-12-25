// L'abbinamento di un'importazione va avanti con l'app in sottofondo (servizio Android in primo piano con la notifica)
// e tiene acceso lo schermo: con lo schermo spento la pagina si ferma.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createBackgroundTask } from '../www/assets/js/background-task.js';

test('starts, updates at most once a second and stops the Android task, and does nothing in the browser', async () => {
	const calls = [];
	let clock = 0;
	const plugin = { start: async options => calls.push(['start', options]), update: async options => calls.push(['update', options]), stop: async options => calls.push(['stop', options]) };
	const task = createBackgroundTask({ title: 'Importo diario e voti', plugin: () => plugin, now: () => clock });
	task.update('prima', 0, 10);
	await task.start('Abbinamento 0/10', 0, 10);
	clock = 500;
	task.update('troppo presto', 1, 10);
	clock = 1200;
	task.update('Abbinamento 2/10', 2, 10);
	await task.stop('Abbinamento finito: 10 trovati. Apri myCimmena per salvare.');
	await task.stop('di nuovo');
	assert.deepEqual(calls, [
		['start', { title: 'Importo diario e voti', text: 'Abbinamento 0/10', progress: 0, max: 10 }],
		['update', { title: 'Importo diario e voti', text: 'Abbinamento 2/10', progress: 2, max: 10 }],
		['stop', { title: 'Importo diario e voti', done: 'Abbinamento finito: 10 trovati. Apri myCimmena per salvare.' }]
	]);
	// Un rifiuto di Android non ferma l'importazione.
	const refusing = createBackgroundTask({ title: 'x', plugin: () => ({ start: async () => { throw new Error('no'); }, stop: async () => {} }) });
	await refusing.start('a');
	await refusing.stop();
	const browser = createBackgroundTask({ title: 'x', plugin: () => null });
	await browser.start('a');
	browser.update('b');
	await browser.stop('c');
});

test('declares the foreground service and keeps the import page awake while matching', () => {
	const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
	const manifest = read('../android/app/src/main/AndroidManifest.xml');
	assert.match(manifest, /<service\s+android:name="\.BackgroundTaskService"\s+android:exported="false"\s+android:foregroundServiceType="dataSync" \/>/);
	assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE"/);
	assert.match(manifest, /android\.permission\.FOREGROUND_SERVICE_DATA_SYNC"/);
	assert.match(read('../android/app/src/main/java/it/mycimmena/app/MainActivity.java'), /registerPlugin\(BackgroundTaskPlugin\.class\)/);
	const service = read('../android/app/src/main/java/it/mycimmena/app/BackgroundTaskService.java');
	assert.match(service, /ServiceCompat\.startForeground\(this, ONGOING_ID, notification, type\)/);
	assert.match(service, /return START_NOT_STICKY;/);
	assert.match(service, /public void onTimeout\(int startId, int fgsType\) \{\s+stopSelf\(\);/);
	const plugin = read('../android/app/src/main/java/it/mycimmena/app/BackgroundTaskPlugin.java');
	assert.match(plugin, /@CapacitorPlugin\(name = "BackgroundTask"\)/);
	assert.match(plugin, /startForegroundService\(getContext\(\), intent\);\s+keepScreenOn\(true\);/);
	assert.match(plugin, /stopService\(new Intent\(getContext\(\), BackgroundTaskService\.class\)\);\s+keepScreenOn\(false\);/);
	assert.match(plugin, /addFlags\(WindowManager\.LayoutParams\.FLAG_KEEP_SCREEN_ON\)/);
	const ui = read('../www/assets/js/import-ui.js');
	assert.match(ui, /const task = createBackgroundTask\(/);
	assert.match(ui, /task\.update\(progressLabel\(progress\), value\.done, value\.total\);/);
	assert.match(ui, /await task\.stop\(!away \? '' :/);
	assert.match(ui, /Tieni lo schermo acceso finché non ha finito/);
});
