//! A scope belongs to one actual future poll, never to a worker or an await.
use super::{Arc, Error, OwnedNotification, ReadStamp, Result, SharedReadiness, Url};
use futures::{Future, future::poll_fn};
use std::cell::RefCell;

#[derive(Clone)]
pub(super) enum Scope {
    Read(Arc<ReadStamp>),
    Notification(Arc<OwnedNotification>),
}
thread_local! { static CURRENT: RefCell<Option<Scope>> = const { RefCell::new(None) }; }
struct Restore(Option<Scope>);
impl Drop for Restore {
    fn drop(&mut self) {
        CURRENT.with(|slot| {
            slot.replace(self.0.take());
        });
    }
}
fn enter(scope: Option<Scope>) -> Restore {
    Restore(CURRENT.with(|slot| slot.replace(scope)))
}
pub(super) async fn run<F: Future>(future: F, scope: Option<Scope>) -> F::Output {
    futures::pin_mut!(future);
    poll_fn(|context| {
        // The RefCell borrow ends before polling any user future; nesting and
        // Pending, completion or unwinding all restore the previous scope.
        let _restore = enter(scope.clone());
        future.as_mut().poll(context)
    })
    .await
}
pub(super) fn read(owner: &SharedReadiness, uri: &Url) -> Result<Option<Arc<ReadStamp>>> {
    let scope = CURRENT.with(|slot| slot.borrow().clone());
    match scope {
        Some(Scope::Read(stamp)) if Arc::ptr_eq(&stamp.owner, owner) && stamp.uri == *uri => {
            Ok(Some(stamp))
        }
        Some(_) => Err(Error::content_modified()),
        None => Ok(None),
    }
}
pub(super) fn notification(owner: &SharedReadiness) -> Option<Arc<OwnedNotification>> {
    CURRENT
        .with(|slot| slot.borrow().clone())
        .and_then(|scope| match scope {
            Scope::Notification(stamp) if Arc::ptr_eq(&stamp.owner, owner) => Some(stamp),
            _ => None,
        })
}
#[cfg(test)]
pub(super) fn empty() -> bool {
    CURRENT.with(|slot| slot.borrow().is_none())
}
