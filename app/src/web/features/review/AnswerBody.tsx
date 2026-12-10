// 回答の見せ方（`AnswerView`）を、種類ごとの部品で描く。種類を足して部品を忘れると、`assertNever` で型エラー。
import { type AnswerView, assertNever } from '../../../shared';
import { BoolView, ChipsView } from './choices';
import { CompareView } from './compare-view';
import { ListView } from './list';
import { MeterView } from './meter';
import { QuoteBlock } from './quote';
import { RankingView } from './ranking';
import { ScalarView } from './scalar';
import { SharesView } from './shares';
import { TableView } from './table';

export function AnswerBody({ view }: { readonly view: AnswerView }) {
  switch (view.kind) {
    case 'chips':
      return <ChipsView view={view} />;
    case 'bool':
      return <BoolView view={view} />;
    case 'meter':
      return <MeterView view={view} />;
    case 'ranking':
      return <RankingView view={view} />;
    case 'shares':
      return <SharesView view={view} />;
    case 'table':
      return <TableView view={view} />;
    case 'list':
      return <ListView view={view} />;
    case 'quote':
      return <QuoteBlock text={view.text} />;
    case 'scalar':
      return <ScalarView view={view} />;
    case 'compare':
      return <CompareView view={view} />;
    default:
      return assertNever(view);
  }
}
