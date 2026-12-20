/**
 * mod_launch_audit - Admin Security & Pre-Launch Checklist
 * Asynchronous Quick-Fix execution & DOM updates.
 */

(() => {
  'use strict';

  const translate = (key, fallback) => {
    if (window.Joomla && window.Joomla.Text && typeof window.Joomla.Text._ === 'function') {
      const value = window.Joomla.Text._(key);
      if (value && value !== key) {
        return value;
      }
    }
    return fallback;
  };

  const formatPlaceholders = (template, values) => template.replace(/%(\d+)\$d/g, (match, index) => {
    const value = values[Number(index) - 1];
    return typeof value === 'undefined' ? match : String(value);
  });

  const initLaunchAudit = () => {
    const options = (window.Joomla && window.Joomla.getOptions('mod_launch_audit')) || {};
    const ajaxUrl = options.ajaxUrl || '';
    const csrfToken = options.csrfToken || '';

    if (!ajaxUrl || !csrfToken) {
      return;
    }

    const modules = document.querySelectorAll('.mod-launch-audit');

    modules.forEach((moduleContainer) => {
      const fixButtons = moduleContainer.querySelectorAll('.mod-launch-audit-fix-btn');

      fixButtons.forEach((btn) => {
        btn.addEventListener('click', async (e) => {
          e.preventDefault();

          const fixKey = btn.dataset.fixKey;
          const checkId = btn.dataset.checkId;

          if (!fixKey) {
            return;
          }

          const confirmMsg = translate('MOD_LAUNCH_AUDIT_JS_CONFIRM_FIX', 'Are you sure you want to apply this automatic fix?');

          if (!window.confirm(confirmMsg)) {
            return;
          }

          const originalContent = btn.innerHTML;
          const fixingText = translate('MOD_LAUNCH_AUDIT_JS_FIXING', 'Applying fix...');

          btn.disabled = true;
          btn.classList.add('is-fixing');
          btn.innerHTML = `<span class="icon-wrench me-1" aria-hidden="true"></span><span class="btn-text">${fixingText}</span>`;

          try {
            const bodyParams = new URLSearchParams();
            bodyParams.append(csrfToken, '1');
            bodyParams.append('fix_key', fixKey);

            const response = await fetch(ajaxUrl, {
              method: 'POST',
              credentials: 'same-origin',
              headers: {
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'X-CSRF-Token': csrfToken,
                'X-Requested-With': 'XMLHttpRequest',
              },
              body: bodyParams.toString(),
            });

            const rawText = await response.text();
            let json = null;
            try {
              json = JSON.parse(rawText);
            } catch (err) {
              json = null;
            }

            if (!response.ok || !json || typeof json !== 'object' || json.success === false) {
              let errMsg = '';
              if (json && typeof json === 'object') {
                if (json.message) {
                  errMsg = json.message;
                } else if (json.data && json.data.message) {
                  errMsg = json.data.message;
                } else if (Array.isArray(json.errors) && json.errors.length > 0) {
                  errMsg = json.errors[0].message || json.errors[0].title || '';
                } else if (json.error) {
                  errMsg = typeof json.error === 'string' ? json.error : (json.error.message || '');
                }
              }

              if (!errMsg) {
                errMsg = translate('MOD_LAUNCH_AUDIT_JS_FIX_ERROR', 'Failed to apply quick fix. Please review server permissions.');
              }

              throw new Error(errMsg);
            }

            const resultData = (json.data && typeof json.data === 'object') ? json.data : json;
            const envelopeSuccess = json.success === true;
            const helperSuccess = resultData.success === undefined ? envelopeSuccess : resultData.success === true;

            if (!envelopeSuccess || !helperSuccess || (resultData.fixKey && resultData.fixKey !== fixKey)) {
              throw new Error(translate('MOD_LAUNCH_AUDIT_JS_FIX_ERROR', 'Failed to apply quick fix. Please review server permissions.'));
            }

            const successMsg = (resultData && resultData.message)
              || translate('MOD_LAUNCH_AUDIT_JS_FIX_SUCCESS', 'Check fixed successfully.');

            if (window.Joomla && typeof window.Joomla.renderMessages === 'function') {
              window.Joomla.renderMessages({ message: [successMsg] });
            }

            // Update all corresponding check cards across tabs
            const matchingItems = moduleContainer.querySelectorAll('.audit-item[data-check-id]');
            matchingItems.forEach((item) => {
              if (item.getAttribute('data-check-id') !== checkId) {
                return;
              }

              item.setAttribute('data-status', 'pass');
              item.classList.remove('status-warning', 'status-fail', 'border-start-warning', 'border-start-danger');
              item.classList.add('status-pass', 'border-start-success');

              const badge = item.querySelector('.audit-badge');
              if (badge) {
                badge.className = 'badge bg-success text-white p-0 d-inline-flex align-items-center justify-content-center audit-badge';
                const passText = translate('MOD_LAUNCH_AUDIT_STATUS_PASS', 'Passed');
                badge.title = passText;
                badge.innerHTML = `<span class="icon-check" aria-hidden="true"></span><span class="visually-hidden">${passText}</span>`;
              }

              // Update current value text
              const currentValEl = item.querySelector('.current-value');
              if (currentValEl) {
                if (fixKey === 'debug' || fixKey === 'disable_compat6') {
                  currentValEl.textContent = translate('MOD_LAUNCH_AUDIT_STATUS_DISABLED', 'Disabled');
                } else if (fixKey === 'error_reporting') {
                  currentValEl.textContent = translate('MOD_LAUNCH_AUDIT_ERROR_REPORTING_DEFAULT', 'Default');
                } else if (fixKey === 'robots') {
                  currentValEl.textContent = translate('MOD_LAUNCH_AUDIT_ROBOTS_DEFAULT_INDEX', 'Index, Follow');
                }
              }

              // Remove the quick fix button since it has passed
              const fixBtn = item.querySelector('.mod-launch-audit-fix-btn');
              if (fixBtn) {
                fixBtn.remove();
              }
            });

            // Recalculate Score and Statistics
            updateModuleStats(moduleContainer);

          } catch (error) {
            const errorMsg = error.message
              || translate('MOD_LAUNCH_AUDIT_JS_NETWORK_ERROR', 'Network error occurred while applying fix.');

            if (window.Joomla && typeof window.Joomla.renderMessages === 'function') {
              window.Joomla.renderMessages({ error: [errorMsg] });
            }

            btn.disabled = false;
            btn.classList.remove('is-fixing');
            btn.innerHTML = originalContent;
          }
        });
      });
    });
  };

  /**
   * Recalculates statistics, score ring, and badges in the module container.
   */
  const updateModuleStats = (moduleContainer) => {
    // Always use the "All Checks" pane so tab selection does not affect the score.
    const allPane = moduleContainer.querySelector('[data-audit-pane="all"]');
    const allItems = allPane
      ? allPane.querySelectorAll('.audit-item')
      : moduleContainer.querySelectorAll('.audit-item');

    let passCount = 0;
    let warningCount = 0;
    let failCount = 0;

    allItems.forEach((item) => {
      const status = item.getAttribute('data-status');
      if (status === 'pass') {
        passCount++;
      } else if (status === 'warning') {
        warningCount++;
      } else if (status === 'fail') {
        failCount++;
      }
    });

    const configuredTotal = Number.parseInt(moduleContainer.getAttribute('data-total-count') || '', 10);
    const totalCount = Number.isFinite(configuredTotal) && configuredTotal > 0
      ? configuredTotal
      : (allItems.length || 10);
    const newScore = Math.round(((passCount * 10) + (warningCount * 5)) / (totalCount * 10) * 100);

    // Update counters
    const countPassEl = moduleContainer.querySelector('.count-pass');
    const countWarningEl = moduleContainer.querySelector('.count-warning');
    const countFailEl = moduleContainer.querySelector('.count-fail');

    if (countPassEl) countPassEl.textContent = String(passCount);
    if (countWarningEl) countWarningEl.textContent = String(warningCount);
    if (countFailEl) countFailEl.textContent = String(failCount);

    // Update score number
    const scoreNumEl = moduleContainer.querySelector('.score-number');
    if (scoreNumEl) {
      scoreNumEl.textContent = String(newScore);
    }

    // Determine color and label
    let progressColor = 'var(--bs-danger)';
    let badgeClass = 'bg-danger';
    let badgeLabel = translate('MOD_LAUNCH_AUDIT_SCORE_CRITICAL', 'Critical Issues Found');

    if (newScore >= 90) {
      progressColor = 'var(--bs-success)';
      badgeClass = 'bg-success';
      badgeLabel = translate('MOD_LAUNCH_AUDIT_SCORE_EXCELLENT', 'Ready for Launch');
    } else if (newScore >= 70) {
      progressColor = 'var(--bs-warning)';
      badgeClass = 'bg-warning text-dark';
      badgeLabel = translate('MOD_LAUNCH_AUDIT_SCORE_WARNING', 'Action Recommended');
    }

    // Update Dial Ring
    const scoreDial = moduleContainer.querySelector('.mod-launch-audit-score-dial');
    if (scoreDial) {
      scoreDial.style.setProperty('--score-pct', `${newScore}%`);
      scoreDial.style.setProperty('--score-color', progressColor);

      const progressCircle = scoreDial.querySelector('.score-ring-progress');
      if (progressCircle) {
        const offset = Math.round(264 - (264 * newScore / 100));
        progressCircle.setAttribute('stroke-dashoffset', String(offset));
      }
    }

    // Update Score Badge
    const scoreBadge = moduleContainer.querySelector('.score-badge');
    if (scoreBadge) {
      scoreBadge.className = `badge ${badgeClass} fs-6 score-badge`;
      scoreBadge.textContent = badgeLabel;
    }

    // Update summary subtitle
    const subtitleEl = moduleContainer.querySelector('.mod-launch-audit-subtitle');
    if (subtitleEl) {
      const template = translate(
        'MOD_LAUNCH_AUDIT_SUBTITLE_COUNTS',
        'Total %1$d checks evaluated: %2$d passed, %3$d warnings, %4$d failed.'
      );
      subtitleEl.textContent = formatPlaceholders(template, [totalCount, passCount, warningCount, failCount]);
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLaunchAudit);
  } else {
    initLaunchAudit();
  }
})();
