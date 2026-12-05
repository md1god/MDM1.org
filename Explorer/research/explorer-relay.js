/* Secure server-side relay client for Explorer. Public endpoint/key only; provider secrets remain in Edge Function env. */
(function(root){
 'use strict';
 var cfg=(root.OFFICE_CONFIG||{}).explorerRelay||{};
 function enabled(){return cfg.enabled===true&&!!cfg.url&&!!cfg.publishableKey&&!!(root.MDM1Auth&&typeof root.MDM1Auth.relay==='function');}
 function call(action,payload){if(!enabled())return Promise.reject(new Error('Explorer server relay غير مهيّأ.'));return root.MDM1Auth.relay(action,payload||{},{url:cfg.url,apikey:cfg.publishableKey});}
 root.ExplorerRelay={enabled:enabled,call:call,whoami:function(){return call('whoami',{});}};
})(typeof window!=='undefined'?window:this);
