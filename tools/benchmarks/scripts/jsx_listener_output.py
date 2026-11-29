"""Exact reviewed packet rewrite for the JSX handler-value semantic fix."""
import os

def assert_listener_output(base, head, count, kind, mode):
    reviewed = os.environ.get('VIZE_REVIEW_LISTENER_VALUES') in ['1','true']
    if not reviewed or kind != 'values' or mode not in ['vapor','composed-vapor']:
        assert base == head, (count,kind,mode)
        return
    old_code = base['code'] if isinstance(base,dict) else base
    new_code = old_code
    for index in range(count):
        for name in ['handlers','once','passive']:
            old = f'e => {name}[{index}](e)'
            assert new_code.count(old) == 1, (count,kind,mode,old)
            new_code = new_code.replace(old,f'{name}[{index}]')
    if isinstance(base,dict):
        expected = dict(base,code=new_code)
    else:
        expected = new_code
    assert expected == head, (count,kind,mode,'only the reviewed handler wrappers may change')
