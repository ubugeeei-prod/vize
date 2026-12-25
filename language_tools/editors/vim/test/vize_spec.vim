set runtimepath^=language_tools/editors/vim
runtime autoload/vize.vim

let s:defaults = vize#normalize({})
call assert_equal(['vize', 'lsp'], s:defaults.cmd)
call assert_equal(['vue', 'art-vue'], s:defaults.allowlist)
call assert_equal({}, s:defaults.initialization_options)

let s:recommended = vize#normalize({'profile': 'recommended'})
call assert_equal({
      \ 'editor': v:true,
      \ 'ecosystem': v:true,
      \ 'lint': v:true,
      \ 'typecheck': v:true,
      \ }, s:recommended.initialization_options)

let s:off = {
      \ 'enabled': v:false,
      \ 'nativeLinkedEditing': v:false,
      \ 'diagnostics': v:false,
      \ 'lint': v:false,
      \ 'typecheck': v:false,
      \ 'editor': v:false,
      \ 'ecosystem': v:false,
      \ 'optionsApi': v:false,
      \ 'legacyVue2': v:false,
      \ 'completion': v:false,
      \ 'signatureHelp': v:false,
      \ 'hover': v:false,
      \ 'definition': v:false,
      \ 'references': v:false,
      \ 'documentSymbols': v:false,
      \ 'workspaceSymbols': v:false,
      \ 'codeActions': v:false,
      \ 'rename': v:false,
      \ 'formatting': v:false,
      \ 'codeLens': v:false,
      \ 'semanticTokens': v:false,
      \ 'documentLinks': v:false,
      \ 'foldingRanges': v:false,
      \ 'inlayHints': v:false,
      \ 'fileRename': v:false,
      \ 'autoInsert': v:false,
      \ 'corsa': v:false,
      \ 'tsgo': v:false,
      \ 'crossFile': v:false,
      \ }
let s:lint = extend(deepcopy(s:off), {'enabled': v:true, 'lint': v:true})
call assert_equal(s:lint, vize#profile('lint'))
call assert_equal(s:off, vize#profile('off'))

let s:lint_profile = vize#profile('lint')
let s:lint_profile.lint = v:false
call assert_equal(s:lint, vize#profile('lint'))

let s:project = map(deepcopy(s:off), {key, value -> v:true})
for s:name in ['off', 'lint']
  let s:wire = json_decode(json_encode(vize#profile(s:name)))
  call assert_equal(s:name ==# 'off' ? s:off : s:lint, extend(deepcopy(s:project), s:wire))
endfor
call assert_equal(s:project, extend(deepcopy(s:project), s:defaults.initialization_options))
let s:partial = vize#normalize({'initialization_options': {'hover': v:false}}).initialization_options
call assert_equal(extend(deepcopy(s:project), {'hover': v:false}), extend(deepcopy(s:project), s:partial))

let s:default_copy = vize#default_config()
let s:default_copy.cmd[0] = 'changed'
call assert_equal(['vize', 'lsp'], vize#default_config().cmd)

let s:custom = vize#normalize({
      \ 'cmd': ['/tmp/vize', 'lsp', '--debug'],
      \ 'allowlist': ['vue'],
      \ 'initialization_options': {'hover': v:true, 'references': v:true},
      \ })
call assert_equal(['/tmp/vize', 'lsp', '--debug'], s:custom.cmd)
call assert_equal(['vue'], s:custom.allowlist)
call assert_equal({'hover': v:true, 'references': v:true}, s:custom.initialization_options)

let s:override_profile = vize#normalize({
      \ 'profile': 'lint',
      \ 'initialization_options': {'hover': v:true, 'references': v:true},
      \ })
call assert_equal({'hover': v:true, 'references': v:true}, s:override_profile.initialization_options)

let s:mutable_opts = {'initialization_options': {'hover': v:true}}
let s:mutable_config = vize#normalize(s:mutable_opts)
let s:mutable_opts.initialization_options.hover = v:false
call assert_equal({'hover': v:true}, s:mutable_config.initialization_options)

let s:mutable_nested_opts = {'initialization_options': {'nested': {'hover': v:true}}}
let s:mutable_nested_config = vize#normalize(s:mutable_nested_opts)
let s:mutable_nested_opts.initialization_options.nested.hover = v:false
call assert_equal({'nested': {'hover': v:true}}, s:mutable_nested_config.initialization_options)

let s:mutable_cmd_opts = {'cmd': ['vize', 'lsp']}
let s:mutable_cmd_config = vize#normalize(s:mutable_cmd_opts)
let s:mutable_cmd_opts.cmd[0] = 'changed'
call assert_equal(['vize', 'lsp'], s:mutable_cmd_config.cmd)

let s:mutable_allowlist_opts = {'allowlist': ['vue', 'art-vue']}
let s:mutable_allowlist_config = vize#normalize(s:mutable_allowlist_opts)
let s:mutable_allowlist_opts.allowlist[0] = 'changed'
call assert_equal(['vue', 'art-vue'], s:mutable_allowlist_config.allowlist)

let s:default_config_nested_copy = vize#default_config()
let s:default_config_nested_copy.initialization_options.editor = v:false
call assert_equal({}, vize#default_config().initialization_options)

let s:lsp_config = vize#vim_lsp_config()
call assert_equal('vize', s:lsp_config.name)
call assert_equal(['vue', 'art-vue'], s:lsp_config.allowlist)
call assert_equal({}, s:lsp_config.initialization_options)
call assert_equal(['vize', 'lsp'], s:lsp_config.cmd({}))
let s:lsp_cmd_copy = s:lsp_config.cmd({})
let s:lsp_cmd_copy[0] = 'changed'
call assert_equal(['vize', 'lsp'], s:lsp_config.cmd({}))

let s:custom_lsp_config = vize#vim_lsp_config({
      \ 'cmd': ['/tmp/vize', 'lsp'],
      \ 'allowlist': ['art-vue'],
      \ 'initialization_options': {'hover': v:true},
      \ })
call assert_equal(['/tmp/vize', 'lsp'], s:custom_lsp_config.cmd({}))
call assert_equal(['art-vue'], s:custom_lsp_config.allowlist)
call assert_equal({'hover': v:true}, s:custom_lsp_config.initialization_options)

" vim-lsp exposes commands from plugin/lsp.vim before its autoload functions
" exist. Verify vize#setup() recognizes that ordinary startup order and lets
" Vim autoload lsp#register_server on demand.
let s:lsp_stub_root = tempname()
call mkdir(s:lsp_stub_root . '/autoload', 'p')
call writefile([
      \ 'function! lsp#register_server(config) abort',
      \ '  let g:vize_test_registered_server = a:config',
      \ 'endfunction',
      \ 'function! lsp#get_server_status(name) abort',
      \ '  return get(g:vize_test_status, a:name, "unknown server")',
      \ 'endfunction',
      \ 'function! lsp#get_server_root_uri(name) abort',
      \ '  return g:vize_test_root_uri',
      \ 'endfunction',
      \ 'function! lsp#notification(name, request) abort',
      \ '  call add(g:vize_test_saved_events, {"server":a:name,"request":a:request})',
      \ '  return 0',
      \ 'endfunction',
      \ ], s:lsp_stub_root . '/autoload/lsp.vim')
execute 'set runtimepath^=' . fnameescape(s:lsp_stub_root)
command! LspStatus echo 'stub'
call vize#setup({'profile': 'lint'})
call assert_equal('vize', g:vize_test_registered_server.name)
call assert_equal(s:lint, g:vize_test_registered_server.initialization_options)
" Unit transport boundary: another running server never receives Vize saves.
call mkdir(s:lsp_stub_root . '/autoload/lsp', 'p')
call writefile([
      \ 'function! lsp#utils#uri_to_path(uri) abort',
      \ '  return substitute(a:uri, "^file://", "", "")',
      \ 'endfunction',
      \ 'function! lsp#utils#path_to_uri(path) abort',
      \ '  return "file://" . a:path',
      \ 'endfunction',
      \ ], s:lsp_stub_root . '/autoload/lsp/utils.vim')
call writefile([
      \ 'function! lsp#callbag#pipe(...) abort',
      \ '  return 0',
      \ 'endfunction',
      \ 'function! lsp#callbag#subscribe(...) abort',
      \ '  return 0',
      \ 'endfunction',
      \ ], s:lsp_stub_root . '/autoload/lsp/callbag.vim')
let s:save_root = tempname()
call mkdir(s:save_root, 'p')
let s:helper = s:save_root . '/policy.mjs'
call writefile(['export default {};'],s:helper)
let g:vize_test_status = {'vize':'exited','other':'running'}
let g:vize_test_root_uri = 'file://' . s:save_root
let g:vize_test_saved_events = []
call assert_equal(0,vize#notify_config_saved(s:helper))
call assert_equal([],g:vize_test_saved_events)
let g:vize_test_status.vize = 'running'
call assert_equal(0,vize#notify_config_saved(s:save_root . '-foreign/policy.mjs'))
call assert_equal(0,vize#notify_config_saved(s:save_root . '/App.vue'))
call assert_equal([],g:vize_test_saved_events)
runtime plugin/vize.vim
execute 'edit ' . fnameescape(s:helper)
write
call assert_equal([{'server':'vize','request':{
      \ 'method':'workspace/didChangeWatchedFiles',
      \ 'params':{'changes':[{'uri':'file://' . fnamemodify(s:helper,':p'),'type':2}]},
      \ }}],g:vize_test_saved_events)
let g:vize_test_status.vize = 'exited'
write
call assert_equal(1,len(g:vize_test_saved_events),'inactive Vize save is ignored')
call delete(s:save_root,'rf')
delcommand LspStatus
execute 'set runtimepath-=' . fnameescape(s:lsp_stub_root)
call delete(s:lsp_stub_root, 'rf')
unlet g:vize_test_registered_server
unlet g:vize_test_status g:vize_test_root_uri g:vize_test_saved_events

try
  call vize#profile('missing')
  call assert_report('expected unknown profile to fail')
catch /unknown vize profile/
endtry

try
  call vize#normalize([])
  call assert_report('expected non-dictionary options to fail')
catch /dictionary/
endtry

try
  call vize#normalize({'cmd': []})
  call assert_report('expected empty cmd to fail')
catch /cmd/
endtry

try
  call vize#normalize({'cmd': ['vize', 1]})
  call assert_report('expected non-string cmd item to fail')
catch /cmd/
endtry

try
  call vize#normalize({'allowlist': ['']})
  call assert_report('expected empty allowlist item to fail')
catch /allowlist/
endtry

try
  call vize#normalize({'allowlist': 'vue'})
  call assert_report('expected non-list allowlist to fail')
catch /allowlist/
endtry

try
  call vize#normalize({'initialization_options': []})
  call assert_report('expected non-dictionary initialization options to fail')
catch /initialization_options/
endtry

runtime ftdetect/vize.vim
execute 'edit ' . fnameescape(tempname() . '.vue')
call assert_equal('vue', &filetype)
execute 'edit ' . fnameescape(tempname() . '.art.vue')
call assert_equal('art-vue', &filetype)
call assert_equal('vue', &syntax)

let s:syntax_root = tempname()
call mkdir(s:syntax_root . '/syntax', 'p')
call writefile(["let b:current_syntax = 'art-vue'"], s:syntax_root . '/syntax/art-vue.vim')
execute 'set runtimepath^=' . fnameescape(s:syntax_root)
syntax on
execute 'edit ' . fnameescape(tempname() . '.art.vue')
call assert_equal('art-vue', &syntax)
call assert_equal('art-vue', b:current_syntax)
execute 'set runtimepath-=' . fnameescape(s:syntax_root)
call delete(s:syntax_root, 'rf')

augroup vize_test_custom_art_syntax
  autocmd!
  autocmd FileType art-vue setlocal syntax=custom-art
augroup END
execute 'edit ' . fnameescape(tempname() . '.art.vue')
call assert_equal('custom-art', &syntax)

if !empty($VIZE_PROFILE_PACKET)
  call writefile([json_encode({'defaults': s:defaults.initialization_options, 'partial': s:partial,
        \ 'recommended': s:recommended.initialization_options, 'lint': vize#profile('lint'), 'off': vize#profile('off')})], $VIZE_PROFILE_PACKET)
endif

if !empty(v:errors)
  cquit
endif

quitall!
