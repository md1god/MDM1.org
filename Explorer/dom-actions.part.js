/* MDM1 Office — delegated DOM actions (CSP: no inline event handlers).
   Markup only carries data-act / data-args; the dispatcher resolves the
   action through the explicit registry below, so a tampered attribute can
   never execute arbitrary code. */
(function () {
  'use strict';

  function callGlobal(name) {
    return function () {
      var fn = window[name];
      return typeof fn === 'function' ? fn.apply(this, arguments) : undefined;
    };
  }
  var ACTIONS = {
    switchTab: callGlobal('switchTab'),
    decideApproval: callGlobal('decideApproval'),
    decideAllApprovals: callGlobal('decideAllApprovals'),
    completeTaskUI: callGlobal('completeTaskUI'),
    selectDirectAgent: callGlobal('selectDirectAgent'),
    undoApproval: callGlobal('undoApproval'),
    copyCheckoutUrl: callGlobal('copyCheckoutUrl'),
    downloadApprovalPackage: callGlobal('downloadApprovalPackage'),
    convertVoteToApproval: callGlobal('convertVoteToApproval'),
    createCustomerPaymentLink: callGlobal('createCustomerPaymentLink'),
    sendCustomerMarketing: callGlobal('sendCustomerMarketing'),
    editCustomer: callGlobal('editCustomer'),
    deleteCustomer: callGlobal('deleteCustomer'),
    forwardMemoToAssistant: callGlobal('forwardMemoToAssistant'),
    markMemoRead: callGlobal('markMemoRead'),
    saveKnowledge: callGlobal('saveKnowledge'),
    forgetLocalMemory: callGlobal('forgetLocalMemory'),
    toggleSchedule: callGlobal('toggleSchedule'),
    triggerSchedule: callGlobal('triggerSchedule'),
    explainDecision: callGlobal('explainDecision'),
    testWebhook: callGlobal('testWebhook'),
    assistantConfirm: callGlobal('assistantConfirm'),
    assistantCancel: callGlobal('assistantCancel'),
    assistantExecute: callGlobal('assistantExecute'),
    runAllConnectorTasks: callGlobal('runAllConnectorTasks'),
    runPlaybook: callGlobal('runPlaybook'),
    restoreSnapshot: callGlobal('restoreSnapshot'),
    downloadSnapshot: function (id) { return window.MDM1Office && window.MDM1Office.downloadSnapshot(id); },
    engUiCreateProject: callGlobal('engUiCreateProject'),
    engUiCreateForecast: callGlobal('engUiCreateForecast'),
    engUiSubmitIntent: callGlobal('engUiSubmitIntent'),
    engUiEditPolicy: callGlobal('engUiEditPolicy'),
    engUiVerify: callGlobal('engUiVerify'),
    engUiStatus: callGlobal('engUiStatus'),
    engUiAddTask: callGlobal('engUiAddTask'),
    recoverEmergency: callGlobal('recoverEmergency'),
    triggerKillSwitchQuick: callGlobal('triggerKillSwitchQuick'),
    endMeeting: callGlobal('endMeeting'),
    markAllMemosRead: callGlobal('markAllMemosRead'),
    runHrWorkloadCheckNow: callGlobal('runHrWorkloadCheckNow'),
    forgetAllLocalMemories: callGlobal('forgetAllLocalMemories'),
    toggleAutoTrust: callGlobal('toggleAutoTrust'),
    exportSopPack: callGlobal('exportSopPack'),
    openModal: function (id) { var el = document.getElementById(id); if (el) el.classList.remove('hidden'); },
    closeModal: function (id) { var el = document.getElementById(id); if (el) el.classList.add('hidden'); }
  };

  function run(el, eventType) {
    var name = el.getAttribute('data-act');
    if (!name || !Object.prototype.hasOwnProperty.call(ACTIONS, name)) return;
    var args = [];
    var raw = el.getAttribute('data-args');
    if (raw) { try { args = JSON.parse(raw); } catch (e) { args = []; } }
    if (!Array.isArray(args)) args = [];
    if (el.getAttribute('data-checked') === '1') args.push(el.checked);
    if (el.getAttribute('data-value') === '1') args.push(el.value);
    ACTIONS[name].apply(el, args);
  }

  function dispatch(event) {
    var el = event.target && event.target.closest ? event.target.closest('[data-act]') : null;
    if (!el) return;
    if (el.disabled) return;
    if (event.type === 'click') event.preventDefault();
    run(el, event.type);
  }

  document.addEventListener('click', dispatch);
  document.addEventListener('change', dispatch);

  window.MDM1DomActions = { actions: ACTIONS, run: run };
})();
