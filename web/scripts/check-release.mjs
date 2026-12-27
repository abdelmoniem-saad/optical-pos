import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phone, productionEnv, registerAddress, browserKey } from './release-settings.mjs'

const render = url => registerAddress({ REGISTER_ADDRESS: 'use-render-address', RENDER_EXTERNAL_URL: url })
test('Render requires explicit selection and the correct production site', () => {
  for (const url of [undefined, phone, 'https://lensy-phone-test.onrender.com',
    'https://lensy-register-test.onrender.com', 'https://lensy-register-test-123.onrender.com',
    'https://star-optics-test.onrender.com', 'https://star-optics.onrender.com.attacker.org']) assert.throws(() => render(url))
  for (const url of ['https://star-optics.onrender.com', 'https://star-optics-a2fc.onrender.com']) {
    assert.equal(render(url), url)
    assert.throws(() => registerAddress({ RENDER_EXTERNAL_URL: url }))
  }
})
test('custom address must be a distinct canonical HTTPS origin', () => {
  for (const value of [undefined, '', phone, 'https://lensy-register-test.onrender.com',
    'https://register.example.com', 'https://localhost', 'https://127.0.0.1', 'http://pc.shop.com',
    'https://pc.shop.com:8888', 'https://user@pc.shop.com', 'https://pc.shop.com/',
    'https://pc.shop.com/login', 'https://pc.shop.com?x', 'https://pc.shop.com#x']) {
    assert.throws(() => registerAddress({ REGISTER_ADDRESS: value }))
  }
  assert.equal(registerAddress({ REGISTER_ADDRESS: 'https://pc.shop.com' }), 'https://pc.shop.com')
})
test('unknown, test or server keys halt the build without disclosing credentials', () => {
  for (const value of [undefined, 'sb_secret_fake', 'sb_publishable_fake', 'eyJ.fake']) {
    assert.throws(() => browserKey(value), { message: 'Expected the production public browser key' })
  }
  assert.throws(() => productionEnv({ REGISTER_ADDRESS: 'https://pc.shop.com' }), /public browser key/)
})
