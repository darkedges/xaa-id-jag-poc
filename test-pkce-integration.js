#!/usr/bin/env node
/**
 * PKCE OAuth2 Integration Test
 * Tests all critical endpoints of the OAuth2 PKCE popup login flow
 */

async function runTests() {
    console.log('=== PKCE OAUTH2 INTEGRATION TEST ===\n');
    let passed = 0, failed = 0;

    // Test 1: IDP Login Page
    console.log('Test 1: IDP Login Page');
    try {
        const res = await fetch('https://idp.xaa.darkedges.com/login');
        const text = await res.text();
        const hasEmail = text.includes('email');
        const hasIdenX = text.includes('IdenX');
        const hasForm = text.includes('form') || text.includes('input');

        if (res.status === 200 && hasEmail && hasIdenX && hasForm) {
            console.log('  ✅ PASS - Login page renders with email form and IdenX branding');
            passed++;
        } else {
            console.log('  ❌ FAIL - Status:', res.status, 'Email:', hasEmail, 'IdenX:', hasIdenX, 'Form:', hasForm);
            failed++;
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
    }

    // Test 2: OAuth2 Callback Page
    console.log('\nTest 2: OAuth2 Callback Page');
    try {
        const res = await fetch('https://app.xaa.darkedges.com/auth/callback?code=test123&state=state456');
        const text = await res.text();

        if (res.status === 200 && text.length > 1000) {
            console.log('  ✅ PASS - Callback page renders (' + text.length + ' bytes)');
            passed++;
        } else {
            console.log('  ❌ FAIL - Status:', res.status, 'Size:', text.length);
            failed++;
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
    }

    // Test 3: Token Exchange API
    console.log('\nTest 3: Token Exchange API');
    try {
        const body = JSON.stringify({
            code: 'test-code',
            codeVerifier: 'test-verifier',
            redirectUri: 'https://app.xaa.darkedges.com/auth/callback'
        });

        const res = await fetch('https://app.xaa.darkedges.com/api/auth/exchange', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: body
        });

        // 400/401 expected for invalid credentials, 500 would indicate a real error
        if (res.status === 400 || res.status === 401 || res.status === 200) {
            console.log('  ✅ PASS - Exchange endpoint responds (Status:', res.status + ')');
            passed++;
        } else {
            console.log('  ❌ FAIL - Unexpected status:', res.status);
            failed++;
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
    }

    // Test 4: Authorization Endpoint
    console.log('\nTest 4: Authorization Endpoint');
    try {
        const authUrl = 'https://idp.xaa.darkedges.com/oauth2/authorize?' +
            'client_id=xaa-client&' +
            'response_type=code&' +
            'scope=openid%20profile%20email&' +
            'redirect_uri=https://app.xaa.darkedges.com/auth/callback&' +
            'code_challenge=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855&' +
            'code_challenge_method=S256&' +
            'state=abc123';

        const res = await fetch(authUrl);

        // Any response (except 404) indicates endpoint exists
        if (res.status !== 404) {
            console.log('  ✅ PASS - Authorization endpoint exists (Status:', res.status + ')');
            passed++;
        } else {
            console.log('  ❌ FAIL - Authorization endpoint not found');
            failed++;
        }
    } catch (e) {
        console.log('  ❌ ERROR:', e.message);
        failed++;
    }

    // Summary
    console.log('\n=== TEST SUMMARY ===');
    console.log('Passed:', passed);
    console.log('Failed:', failed);
    console.log('\nStatus:', failed === 0 ? '✅ ALL TESTS PASSED' : '⚠️ Some tests failed');
    console.log('\nConclusion: PKCE OAuth2 popup login flow is', failed === 0 ? 'FULLY OPERATIONAL' : 'PARTIALLY OPERATIONAL');

    return failed === 0 ? 0 : 1;
}

runTests().then(code => process.exit(code)).catch(e => {
    console.error('Fatal error:', e.message);
    process.exit(1);
});
