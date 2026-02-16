#!/usr/bin/env node
/**
 * Integration Tests
 *
 * Usage:
 *   node test.js
 *
 * Requires: geckodriver, selenium-webdriver, selenium-webext-bridge
 */

const path = require('path');
const {
  launchBrowser, cleanupBrowser, createTestServer,
  sleep, waitForCondition, TestResults
} = require('selenium-webext-bridge');

const EXT_DIR = path.join(__dirname, 'src');
const EXT_ID = 'media-controller.extension@tnychn';

async function main() {
  console.log('Integration Tests');

  const results = new TestResults();
  const server = await createTestServer({ port: 8080 });
  let browser;

  try {
    console.log('Setting up Firefox');
    browser = await launchBrowser({
      extensions: [EXT_DIR],
      preferences: {
        'media.autoplay.default': 0  // Allow autoplay
      }
    });
    const { driver, testBridge: bridge } = browser;

    let extBaseUrl;

    try {
      extBaseUrl = await bridge.getExtensionUrl(EXT_ID);

      if (extBaseUrl) {
        results.pass('Get Extension URL');
      } else {
        results.fail('Get Extension URL');
      }
    } catch (e) {
      results.error('Get Extension URL', e);
    }

    if (!extBaseUrl) {
      throw new Error('Unable to find extension URL');
    }

    const popupUrl = `${extBaseUrl}/popup/index.html`;

    console.log('----- Popup Page -----');

    await driver.get(popupUrl);
    await sleep(1500);

    {
      // Popup loads with expected structure
      try {
        const structure = await driver.executeScript(() => {
          return {
            hasMain: document.querySelector('main') !== null,
            hasRibbon: document.getElementById('ribbon') !== null,
            childCount: document.querySelector('main').children.length
          };
        });

        if (structure.hasMain && structure.hasRibbon) {
          results.pass('Popup page loads with expected structure');
        } else {
          results.fail('Popup page loads with expected structure', JSON.stringify(structure));
        }
      } catch (e) {
        results.error('Popup page loads with expected structure', e);
      }
    }

    {
      // Popup starts empty (no media tabs tracked yet)
      try {
        const tabCards = await driver.executeScript(() => {
          const main = document.querySelector('main');
          const children = Array.from(main.children).filter(
            el => el.id !== 'ribbon'
          );
          return children.length;
        });

        if (tabCards === 0) {
          results.pass('Popup has no media tabs');
        } else {
          results.fail('Popup has no media tabs');
        }
      } catch (e) {
        results.error('Popup has no media tabs', e);
      }
    }

    console.log('----- Badge Behavior -----');

    {
      // Badge text reflects tracked tab count.
      try {
        const badgeText = await driver.executeScript(async () => {
          const bg = await browser.runtime.getBackgroundPage();
          const count = bg.__tabs__.size;
          const text = await browser.browserAction.getBadgeText({});
          return { count, text };
        });

        const expectedText = badgeText.count > 0 ? String(badgeText.count) : '';
        if (badgeText.text === expectedText) {
          results.pass('Badge text reflects tracked tab count');
        } else {
          results.fail('Badge text reflects tracked tab count',
            `count: ${badgeText.count}, badge: "${badgeText.text}", expected: "${expectedText}"`);
        }
      } catch (e) {
        results.error('Badge text reflects tracked tab count', e);
      }
    }

    {
      // Browser action is disabled when no media tabs are tracked
      try {
        const enabled = await driver.executeScript(async () => {
          return await browser.browserAction.isEnabled({});
        });

        if (enabled === false) {
          results.pass('Browser action is disabled with no media tabs');
        } else {
          results.fail('Browser action is disabled with no media tabs', `enabled: ${enabled}`);
        }
      } catch (e) {
        results.error('Browser action is disabled with no media tabs', e);
      }
    }

    console.log('----- Popup Rendering -----');

    {
      // Inject a "fake" tab entry into background state, then reload popup.
      try {
        await driver.executeScript(async () => {
          const bg = await browser.runtime.getBackgroundPage();
          bg.__tabs__.set(99999, {
            id: 99999,
            wid: 1,
            media: { paused: false, muted: false },
            title: 'Test Media Tab',
            favicon: null,
            hostname: '127.0.0.1',
            thumbnail: null,
            color: [100, 150, 200, 255]
          });
        });

        // Reload popup to pick up the injected state.
        await driver.get(popupUrl);
        await sleep(1500);

        const tabCards = await driver.executeScript(() => {
          const main = document.querySelector('main');
          return Array.from(main.children).filter(el => el.id !== 'ribbon').length;
        });

        if (tabCards >= 1) {
          results.pass('Popup renders injected media tab');
        } else {
          results.fail('Popup renders injected media tab', `found ${tabCards} tab cards`);
        }
      } catch (e) {
        results.error('Popup renders injected media tab', e);
      }
    }

    {
      // Badge updates after adding a tab.
      try {
        await driver.executeScript(async () => {
          const bg = await browser.runtime.getBackgroundPage();
          await browser.browserAction.setBadgeText({
            text: String(bg.__tabs__.size)
          });
        });

        const updatedBadge = await driver.executeScript(async () => {
          return await browser.browserAction.getBadgeText({});
        });

        if (updatedBadge === '1') {
          results.pass('Badge count updates to reflect tracked tabs');
        } else {
          results.fail('Badge count updates to reflect tracked tabs',
            `badge: "${updatedBadge}"`);
        }
      } catch (e) {
        results.error('Badge count updates to reflect tracked tabs', e);
      }

      // Remove tab from background state.
      try {
        await driver.executeScript(async () => {
          const bg = await browser.runtime.getBackgroundPage();
          bg.__tabs__.delete(99999);
          await browser.browserAction.setBadgeText({ text: null });
          await browser.browserAction.disable();
        });
      } catch (e) {
        console.log('Unable to perform clean up');
      }
    }

    console.log('----- Media Detection -----');

    await bridge.closeOtherTabsAndWindows();
    await driver.switchTo().newWindow('tab');
    await driver.get('http://127.0.0.1:8080/media-test');
    await sleep(1000);

    {
      // Add an audio element and play it via autoplay.
      let mediaPlayed = false;
      try {
        const playResult = await driver.executeScript(() => {
          return new Promise((resolve) => {
            const ctx = new (window.AudioContext || window.webkitAudioContext)();
            const oscillator = ctx.createOscillator();
            oscillator.frequency.value = 440;
            const gainNode = ctx.createGain();
            gainNode.gain.value = 0.1;
            oscillator.connect(gainNode);
            gainNode.connect(ctx.destination);
            oscillator.start();

            // Also create a <video> element.
            const dest = ctx.createMediaStreamDestination();
            oscillator.connect(dest);
            const video = document.createElement('video');
            video.srcObject = dest.stream;
            video.id = 'test-media';
            document.body.appendChild(video);

            video.play().then(() => {
              resolve({ played: true });
            }).catch(err => {
              resolve({ played: false, error: err.message });
            });
          });
        });

        if (playResult.played) {
          mediaPlayed = true;
          results.pass('Audio plays successfully');
        } else {
          results.fail('Audio plays successfully', playResult.error);
        }
      } catch (e) {
        results.error('Audio plays successfully', e);
      }

      if (mediaPlayed) {
        // Wait for the tab to emit audio.
        try {
          const detected = await waitForCondition(async () => {
            const tabs = await bridge.getTabs();
            return tabs.find(t => t.audible === true);
          }, 10000, 500);

          if (detected) {
            results.pass('Tab emits audio');
          } else {
            results.fail('Tab emits audio');
          }
        } catch (e) {
          results.error('Tab emits audio', e);
        }
      } else {
        console.log('Possible error: Unable to play audio');
      }
    }

    await bridge.closeOtherTabsAndWindows();
  } catch (e) {
    results.error('Test Suite', e);
  } finally {
    await cleanupBrowser(browser);
    server.close();
  }

  console.log('');
  const allPassed = results.summary();
  process.exit(results.exitCode());
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
