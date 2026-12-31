import app from 'flarum/forum/app';
import isWidgetRoute from '../utils/isWidgetRoute';
import * as Mithril from 'mithril';
import Component from 'flarum/common/Component';

import sortWidgets from '../../common/utils/sortWidgets';
import { isModern, sideColumn } from '../../../modern/Side';

export default class EndWidgetSection extends Component {
  view(): Mithril.Children {
    if (!isWidgetRoute()) return null;
    if (!app.widgets.get('end').length) return null;

    if (isModern()) return sideColumn(sortWidgets(app.widgets.get('end')));

    return (
      <div className="FofWidgets-sideNavAlt FofWidgets-WidgetSection">
        {sortWidgets(app.widgets.get('end')).map((widget) => widget.component.component({ state: widget.state }))}
      </div>
    );
  }
}
