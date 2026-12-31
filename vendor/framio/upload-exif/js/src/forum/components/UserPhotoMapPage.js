import UserPage from 'flarum/forum/components/UserPage';
import PhotoMapView from './PhotoMapView';
import { isModernView } from '../utils/modernView';

export default class UserPhotoMapPage extends UserPage {
  oninit(vnode) {
    super.oninit(vnode);
    this.loadUser(m.route.param('username'));
  }

  content() {
    if (!this.user) return null;
    if (isModernView()) return <div className="UserPhotoMapPage"><PhotoMapView username={this.user.username()} height="min(680px, calc(100vh - 150px))" /></div>;

    return (
      <div className="UserPhotoMapPage">
        <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
          <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>
            <i className="fas fa-map-marked-alt" style={{ marginRight: '8px', color: 'var(--primary-color, #1456D6)' }} />
            {this.user.displayName()} — Fotoğraf Haritası
          </h3>
        </div>
        <PhotoMapView username={this.user.username()} height="560px" />
      </div>
    );
  }
}
