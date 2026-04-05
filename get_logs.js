import puppeteer from 'puppeteer';

(async () => {
    const browser = await puppeteer.launch();
    const page = await browser.newPage();
    
    page.on('console', msg => console.log('BROWSER_LOG:', msg.text()));
    page.on('pageerror', err => console.log('BROWSER_ERROR:', err.toString()));
    
    try {
        await page.goto('http://localhost:5174', { waitUntil: 'networkidle0', timeout: 5000 });
    } catch (e) {
        console.log('Timeout (which is fine, just getting logs)');
    }
    await browser.close();
})();
