import type { ReactNode } from 'react';
import type { Content } from '../../../../shared/content';
import { ActionForm, HitDieForm, ItemForm, LanguagesForm, ProficiencyForm, SpellcastingForm, SpellForm, TableForm, TitlesForm } from '../../editor/blocks';
import { EffectList } from '../../editor/EffectForm';
import { GrantList } from '../../editor/GrantForm';
import { Plainly, type Change } from '../../editor/parts';
import type { FieldProblem } from '../../editor/problems';
import type { Block, Draft } from '../../library/merge';
import { BLOCK, type NameOf } from '../../library/words';
import { Button } from '../../ui/Button';
import { FieldError } from '../../ui/fields';
import { Sheet } from '../../ui/Sheet';

export type ChangeBlock = (value: unknown, removed?: string) => void;

export function BlockForm({ block, draft, change, name, problems }: { block: Block; draft: Draft; change: ChangeBlock; name: NameOf; problems: FieldProblem[] }) {
  const props = <B extends Block>(b: B) => ({ value: draft[b] as NonNullable<Content[B]>, onChange: change as Change<NonNullable<Content[B]>>, name, problems });
  switch (block) {
    case 'grants': return <GrantList {...props('grants')} path="grants" />;
    case 'effects': return <EffectList {...props('effects')} path="effects" onItem={draft.item && (draft.item.weapon ? 'weapon' : 'item')} />;
    case 'hitDie': return <HitDieForm {...props('hitDie')} />;
    case 'proficiency': return <ProficiencyForm {...props('proficiency')} />;
    case 'languages': return <LanguagesForm {...props('languages')} />;
    case 'spellcasting': return <SpellcastingForm {...props('spellcasting')} />;
    case 'titles': return <TitlesForm {...props('titles')} />;
    case 'item': return <ItemForm {...props('item')} />;
    case 'spell': return <SpellForm {...props('spell')} />;
    case 'action': return <ActionForm {...props('action')} />;
    case 'table': return <TableForm {...props('table')} />;
  }
}

/** Lists that show a problem beside its own line. */
export const onLine = (path: string) => /^(grants|effects|titles)\[|^table\.rows\[|^spell\.(applies|criticalApplies)\[/.test(path);

/** One part of the card, opened over it. What is changed is on the card at once. */
export function PartEditor({ block, draft, change, name, problems, note, onDone, onRemove, onClose }: {
  block: Block; draft: Draft; change: ChangeBlock; name: NameOf; problems: FieldProblem[]; note?: ReactNode; onDone: () => void;
  /** Absent for a part this kind cannot be without. */
  onRemove?: () => void; onClose: () => void;
}) {
  return (
    <Sheet title={BLOCK[block].title} onClose={onClose} foot={<div className="actions">{onRemove && <Button onClick={onRemove}>Remove</Button>}<Button look="main" grow onClick={onDone}>Done</Button></div>}>
      <Plainly value={true}><BlockForm block={block} draft={draft} change={change} name={name} problems={problems} /></Plainly>
      {problems.filter((p) => !onLine(p.path)).map((p) => <FieldError key={p.path + p.message}>{p.message}</FieldError>)}
      {note}
    </Sheet>
  );
}
