import { ComponentAttrs } from 'flarum/common/Component';
import Page from 'flarum/common/components/Page';
import PageStructure from 'flarum/forum/components/PageStructure';
import IndexSidebar from 'flarum/forum/components/IndexSidebar';
import Mithril from 'mithril';
import app from 'flarum/forum/app';
import { ApiStoryResponse } from '../types';
import LoadingIndicator from 'flarum/common/components/LoadingIndicator';
import CompleteStoryModal from "../components/modals/CompleteStoryModal";

export default class GlobalStories extends Page {
  public loading: boolean = false;
  public globalStories: ApiStoryResponse | null = null;
  public denied: boolean = false;

  oninit(vnode: Mithril.Vnode<ComponentAttrs, this>) {
    super.oninit(vnode);
    app.setTitle(String(app.translator.trans('justoverclock-profile-stories.forum.globalStoriesTitle')));
    this.getStories();
  }

  getStories(url = `${app.forum.attribute('apiUrl')}/global-stories`) {
    this.loading = true;

    app
      .request({
        method: 'GET',
        url,
        errorHandler: (error) => {
          this.denied = error.status === 401 || error.status === 403;
          if (!this.denied) throw error;
        },
      })
      .then((res) => {
        this.globalStories = res as ApiStoryResponse;
        m.redraw();
      })
      .catch(() => {})
      .finally(() => {
        this.loading = false;
        m.redraw();
      });
  }

  view(vnode: Mithril.Vnode<ComponentAttrs, this>): Mithril.Children {
    return (
      <PageStructure className="IndexPage GlobalStoriesPage" sidebar={() => <IndexSidebar />}>
            <div className="IndexPage-results">
              <h1 style={{ margin: 0 }} className="glostitle">
                {app.translator.trans('justoverclock-profile-stories.forum.globalStoriesTitle')}
              </h1>
              {this.loading && <LoadingIndicator />}
              {this.denied && <p className="global-stories-description">Bu bölümü görmeye yetkiniz yok.</p>}
              {!this.loading && this.globalStories && this.globalStories.data.length <= 0 && (
                <p className="global-stories-description">{app.translator.trans('justoverclock-profile-stories.forum.globalStoriesEmpty')}</p>
              )}
              {!this.loading && this.globalStories && this.globalStories.data.length > 0 && (
                <div>
                  <p className="global-stories-description">{app.translator.trans('justoverclock-profile-stories.forum.globalStoriesDescription')}</p>
                  <div className="stories-all">
                    {!this.loading &&
                      this.globalStories &&
                      this.globalStories.data.map((story) => (
                          <div
                            onclick={() => app.modal.show(CompleteStoryModal, { story })}
                            className="story-item"
                            style={{
                              backgroundImage: `url(${story.attributes.imgUrl})`,
                              backgroundSize: 'cover',
                            }}
                          >
                            <div className="story-text-wrapper-global">
                              <h3>
                                <i style={{ marginRight: '5px' }} class={`fa-solid ${story.attributes.contentIcon}`}></i>
                                {story.attributes.title}
                              </h3>
                              <p>
                                <i style={{ marginRight: '5px' }} class={`fas fa-user`}></i>
                                {story.attributes.username}
                              </p>
                            </div>
                          </div>
                      ))}
                  </div>
                </div>
              )}
              {!this.loading && this.globalStories && this.globalStories.data.length > 15 && (
                <div className="user-story-pagination">
                  <button
                    disabled={this.globalStories && this.globalStories?.data.length <= 19}
                    class="Button"
                    onclick={() => this.getStories(this.globalStories?.links.prev)}
                  >
                    {app.translator.trans('justoverclock-profile-stories.forum.prevPage')}
                  </button>
                  <button
                    disabled={this.globalStories && this.globalStories?.data.length <= 19}
                    class="Button"
                    onclick={() => this.getStories(this.globalStories?.links.next)}
                  >
                    {app.translator.trans('justoverclock-profile-stories.forum.nextPage')}
                  </button>
                </div>
              )}
            </div>
      </PageStructure>
    );
  }
}
