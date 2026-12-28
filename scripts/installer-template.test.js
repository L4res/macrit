const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

const config = JSON.parse(read('src-tauri/tauri.conf.json'));
const template = read('src-tauri/nsis/installer.nsi');
const helper = read('src-tauri/nsis/macrit-installer.nsh');

function position(text, needle, from = 0) {
  const index = text.indexOf(needle, from);
  assert.notEqual(index, -1, `não encontrado: ${needle}`);
  return index;
}

test('configuração usa o template NSIS próprio do Macrit', () => {
  const nsis = config.bundle.windows.nsis;
  assert.equal(nsis.template, 'nsis/installer.nsi');
  assert.equal(nsis.installMode, 'currentUser');
  assert.equal(nsis.installerHooks, 'nsis/installer-hooks.nsh');
});

test('instalador nunca oferece Ignorar e extrai com SetOverwrite try', () => {
  assert.match(template, /^\s*AllowSkipFiles off\s*$/m);
  assert.match(template, /!include "\$\{TAURIDIR\}\\nsis\\macrit-installer\.nsh"/);
  assert.doesNotMatch(helper, /\{\{/);
  assert.match(template, /^\s*SetOverwrite try\s*$/m);
  assert.match(template, /^\s*SetOverwrite on\s*$/m);
  assert.doesNotMatch(template, /^\s*File\s+\/nonfatal\b/m);
});

test('cópia ocorre em staging antes de trocar arquivos e gravar registro/atalhos', () => {
  const preflight = position(template, 'Call MacritPreflight');
  const beginStaging = position(template, 'Call MacritBeginStaging');
  const stagingOut = position(template, 'SetOutPath "$MacritStagingDir"');
  const firstExtract = position(template, 'File "${MAINBINARYSRCPATH}"');
  const overwriteTry = position(template, 'SetOverwrite try');
  assert.ok(overwriteTry < firstExtract);
  const verifyStaged = position(template, 'Call MacritVerifyStaged');
  const commit = position(template, 'Call MacritCommitFiles');
  const verifyInstalled = position(template, 'Call MacritVerifyInstalled');
  const registry = position(template, 'WriteRegStr SHCTX "${MANUPRODUCTKEY}"');
  const shortcut = position(template, 'Call CreateOrUpdateStartMenuShortcut');
  const finish = position(template, 'Call MacritFinish');

  assert.ok(preflight < beginStaging);
  assert.ok(beginStaging < stagingOut);
  assert.ok(stagingOut < firstExtract);
  assert.ok(firstExtract < verifyStaged);
  assert.ok(verifyStaged < commit);
  assert.ok(commit < verifyInstalled);
  assert.ok(verifyInstalled < registry);
  assert.ok(registry < shortcut);
  assert.ok(shortcut < finish);
  assert.ok(position(template, 'WriteUninstaller "$MacritStagingDir\\uninstall.exe"') < verifyStaged);
  assert.doesNotMatch(template, /WriteUninstaller "\$INSTDIR\\uninstall\.exe"/);
});

test('transação usa diário, backup e rollback antes de falhar', () => {
  for (const needle of [
    'MacritRecoverPrevious',
    'MacritCommitFiles',
    'MacritRollbackFiles',
    'MacritJournalWrite',
    'MacritVerifyStaged',
    'MacritVerifyInstalled',
    'MoveFileExW',
    'macritErrAccessDenied',
    'macritErrFileInUse',
    'macritErrAntivirus',
    'macritErrDiskFull',
    'macritErrInvalidDrive',
    'macritErrMissingFile',
  ]) {
    assert.match(helper, new RegExp(needle));
  }

  // O diário registra O| antes de mover o antigo e N| quando não havia antigo.
  assert.match(helper, /StrCpy \$MacritPrefix "O\|"/);
  assert.match(helper, /StrCpy \$MacritPrefix "N\|"/);
  // Códigos Win32 reais são capturados com ?e; GetLastError isolado é impreciso.
  assert.match(helper, /MoveFileExW\([^\n]*\)\s+i\s+\.r\d+\s+\?e/);
  assert.match(helper, /CreateFileW\([^\n]*\)\s+p\s+\.r\d+\s+\?e/);
  assert.doesNotMatch(helper, /GetLastError\(\)/);
  // Lista e diário usam FILE_APPEND_DATA; o modo "a" do FileOpen sobrescreve.
  assert.match(helper, /CreateFileW\(w "\$MacritAppendPath", i 0x4,/);
  assert.doesNotMatch(helper, /FileOpen[^\n]*"\s*a"\s*$/m);
  // O executável principal é conferido explicitamente antes e depois da troca.
  assert.ok(helper.includes('$MacritStagingDir\\${MAINBINARYNAME}.exe'));
  assert.ok(helper.includes('$INSTDIR\\${MAINBINARYNAME}.exe'));
  // Falhas de troca chamam o rollback e mostram o erro ou a falha de restauração.
  const commitStart = position(helper, 'Function MacritCommitFiles');
  const commitEnd = position(helper, 'Function MacritFinish');
  const commit = helper.slice(commitStart, commitEnd);
  assert.match(commit, /Call MacritRollbackFiles\s+\$\{If\} \$MacritRollbackFailed = 1\s+Call MacritShowRecoveryFailed\s+\$\{Else\}\s+Call MacritShowFailure/);
  // Rollback restaura backup e remove arquivo novo; nunca apaga pasta inteira da instalação.
  assert.doesNotMatch(template, /RMDir \/r "\$INSTDIR"/);
  assert.doesNotMatch(helper, /RMDir \/r "\$INSTDIR"/);
});

test('mensagens de erro existem nos três idiomas', () => {
  const keys = [
    'macritErrAccessDenied',
    'macritErrFileInUse',
    'macritErrAntivirus',
    'macritErrDiskFull',
    'macritErrInvalidDrive',
    'macritErrGeneric',
    'macritErrMissingFile',
    'macritErrRecoveryFailed',
  ];
  for (const key of keys) {
    for (const language of ['LANG_PORTUGUESEBR', 'LANG_SPANISH', 'LANG_ENGLISH']) {
      assert.match(helper, new RegExp(`LangString ${key} \\$\\{${language}\\}`), `${key} em ${language}`);
    }
  }
});
